"""Offline checks for the trusted follow-up to read-only pull request CI."""

import json

import merge_dependabot as policy
import pytest

SHA = "a" * 40
BRANCH = "dependabot/npm_and_yarn/site/site-routine-abcd"
BOT = {"login": "dependabot[bot]"}
REPO = {"full_name": "slicedearth/contract-delta-au"}
PATCH = "- dependency-name: example\n  update-type: version-update:semver-patch"
MINOR = "- dependency-name: other\n  update-type: version-update:semver-minor"


def message(entries: str, summary: str = "") -> str:
    return f"{summary}\n---\nupdated-dependencies:\n{entries}\n...\n"


@pytest.fixture
def candidate():
    run = {
        "event": "pull_request",
        "path": ".github/workflows/ci.yml",
        "conclusion": "success",
        "actor": BOT,
        "head_repository": REPO,
        "head_sha": SHA,
        "head_branch": BRANCH,
        "pull_requests": [{"number": 42}],
    }
    pr = {
        "state": "open",
        "draft": False,
        "base": {"repo": REPO, "ref": "main"},
        "head": {"repo": REPO, "sha": SHA, "ref": BRANCH},
        "user": BOT,
        "commits": 1,
        "changed_files": 1,
    }
    commit = {
        "author": BOT,
        "sha": SHA,
        "commit": {"verification": {"verified": True}, "message": message(PATCH + "\n" + MINOR)},
    }
    files = [{"filename": "site/package-lock.json", "status": "modified"}]
    return run, pr, [commit], files


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("event", "push"),
        ("path", ".github/workflows/other.yml"),
        ("conclusion", "failure"),
        ("actor", {"login": "contributor"}),
        ("head_repository", {"full_name": "someone/fork"}),
        ("head_sha", "b" * 40),
        ("head_branch", "dependabot/pip/other"),
    ],
)
def test_requires_successful_matching_ci(candidate, field, value):
    run, *rest = candidate
    assert policy.eligible(run, *rest)
    assert not policy.eligible({**run, field: value}, *rest)


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("draft", True),
        ("state", "closed"),
        ("base", {"repo": REPO, "ref": "dev"}),
        ("user", {"login": "contributor"}),
        ("head", {"repo": {"full_name": "someone/fork"}, "sha": SHA, "ref": BRANCH}),
        ("commits", 2),
        ("changed_files", 2),
    ],
)
def test_requires_open_bot_pr_with_complete_diff(candidate, field, value):
    run, pr, commits, files = candidate
    assert not policy.eligible(run, {**pr, field: value}, commits, files)


def test_requires_single_verified_bot_commit(candidate):
    run, pr, commits, files = candidate
    assert not policy.eligible(run, pr, commits * 2, files)
    commits[0]["commit"]["verification"]["verified"] = False
    assert not policy.eligible(*candidate)
    commits[0]["commit"]["verification"]["verified"] = True
    commits[0]["author"] = {"login": "someone"}
    assert not policy.eligible(*candidate)


def test_every_upgrade_must_be_compatible():
    assert not policy.compatible("Bump example")
    assert not policy.compatible(message(PATCH + "\n" + MINOR.replace("minor", "major")))
    assert not policy.compatible(message(PATCH + "\n- dependency-name: unknown"))
    entry = "- dependency-name: example\n  dependency-version: 1.3.4"
    assert policy.compatible(
        message(entry, "Bumps [example](https://example.org) from 1.3.2 to 1.3.4.")
    )
    assert policy.compatible(message(entry + "\n" + MINOR, "Updates `example` from 1.2.0 to 1.3.4"))
    assert not policy.compatible(message(entry, "Updates `example` from 0.3.4 to 1.3.4"))
    assert not policy.compatible(message(entry, "Updates `example` from 1.4.4 to 1.3.4"))
    assert not policy.compatible(message(entry, "Updates `other` from 1.2.0 to 1.3.4"))
    assert not policy.compatible(message(entry, "Updates `example` from 1.2.0 to 1.3.5"))
    ambiguous = "Updates `example` from 1.2.0 to 1.3.4\n" * 2
    assert not policy.compatible(message(entry, ambiguous))


def test_only_existing_dependency_files_and_action_pins():
    manifest = {"filename": "pyproject.toml", "status": "modified"}
    assert policy.allowed_files("dependabot/pip/python-routine-xyz", [manifest])
    assert not policy.allowed_files(BRANCH, [manifest])
    workflow = {
        "filename": ".github/workflows/ci.yml",
        "status": "modified",
        "changes": 2,
        "patch": (
            f"-  uses: actions/checkout@{SHA} # v7.0.0\n"
            f"+  uses: actions/checkout@{'b' * 40} # v7.1.0"
        ),
    }
    branch = "dependabot/github_actions/actions-routine-xyz"
    assert policy.allowed_files(branch, [workflow])
    assert not policy.allowed_files(branch, [{**workflow, "changes": 3}])
    for edit in ("+  run: echo hi", "+  uses: actions/checkout@main"):
        assert not policy.allowed_files(
            branch, [{**workflow, "changes": 3, "patch": workflow["patch"] + "\n" + edit}]
        )
    assert not policy.allowed_files(branch, [workflow, manifest])


@pytest.fixture
def view():
    return {
        "headRefOid": SHA,
        "mergeStateStatus": "CLEAN",
        "reviewDecision": "",
        "latestReviews": [],
        "statusCheckRollup": [
            {"workflowName": "CI", "name": "test", "status": "COMPLETED", "conclusion": "SUCCESS"},
            {"name": "CodeQL", "status": "COMPLETED", "conclusion": "NEUTRAL"},
        ],
    }


def test_block_failed_missing_pending_or_rejected_checks(view):
    assert policy.ready(view, SHA)
    assert not policy.ready(view, "b" * 40)
    assert not policy.ready({**view, "mergeStateStatus": "UNSTABLE"}, SHA)
    assert not policy.ready({**view, "statusCheckRollup": []}, SHA)
    assert not policy.ready({**view, "latestReviews": [{"state": "CHANGES_REQUESTED"}]}, SHA)
    for result in ("IN_PROGRESS", "FAILURE", "CANCELLED", "SKIPPED"):
        view["statusCheckRollup"][1]["conclusion"] = result
        assert not policy.ready(view, SHA)


@pytest.mark.parametrize("stale", [False, True])
def test_only_the_tested_revision_can_merge(candidate, view, tmp_path, monkeypatch, stale):
    run, pr, commits, files = candidate
    event = tmp_path / "event.json"
    event.write_text(json.dumps({"workflow_run": run}))
    monkeypatch.setenv("GITHUB_EVENT_PATH", str(event))
    output = tmp_path / "output"
    monkeypatch.setenv("GITHUB_OUTPUT", str(output))
    if stale:
        view["headRefOid"] = "b" * 40
    responses = iter([pr, commits, files, view])
    writes = []

    def fake_gh(*args):
        if "PUT" in args:
            writes.append(args)
            return {"merged": True, "sha": "c" * 40}
        return next(responses)

    monkeypatch.setattr(policy, "gh", fake_gh)
    policy.main()
    if stale:
        assert not writes
        assert not output.exists()
    else:
        assert output.read_text() == "merged=true\n"
        assert writes == [
            (
                "api",
                "-X",
                "PUT",
                f"repos/{policy.REPO}/pulls/42/merge",
                "-f",
                f"sha={SHA}",
                "-f",
                "merge_method=squash",
            )
        ]
