"""Apply the merge policy to a successful CI run using only trusted runner tools."""

import json
import os
import re
import subprocess
import time
from pathlib import Path

BOT = "dependabot[bot]"
REPO = "slicedearth/contract-delta-au"
VERSION = r"v?(\d+)\.(\d+)\.(\d+)"
PIN = re.compile(r"^[+-](\s+uses: actions/[\w-]+)@[a-f0-9]{40} # " + VERSION + "$")


def compatible(message: str) -> bool:
    """Check every update, including fixes for which the bot omits update-type."""
    body, _, metadata = message.partition("\n---\nupdated-dependencies:\n")
    block, end, _ = metadata.partition("\n...\n")
    entries = re.split(r"^- dependency-name: ", block, flags=re.MULTILINE)
    if not end or entries[0] or len(entries) < 2:
        return False
    for entry in entries[1:]:
        name = entry.partition("\n")[0].strip('"')
        if not name:
            return False
        kind = re.search(r"^  update-type: (.+)$", entry, re.MULTILINE)
        if kind:
            if kind[1] not in {"version-update:semver-patch", "version-update:semver-minor"}:
                return False
            continue
        # Security updates use either a single Bumps link or one Updates line per package.
        package = re.escape(name)
        bumps = list(
            re.finditer(
                rf"^(?:Bumps \[{package}\]\(\S+\)|Updates `{package}`) "
                rf"from {VERSION} to {VERSION}\.?$",
                body,
                re.MULTILINE,
            )
        )
        if len(bumps) != 1:
            return False
        bump = bumps[0]
        version = re.search(r"^  dependency-version: (.+)$", entry, re.MULTILINE)
        if (
            not version
            or version[1].strip('"').removeprefix("v") != ".".join(bump.group(4, 5, 6))
            or bump[1] != bump[4]
            or tuple(map(int, bump.group(1, 2, 3))) >= tuple(map(int, bump.group(4, 5, 6)))
        ):
            return False
    return True


def pins_only(file: dict) -> bool:
    """An action update may only replace existing full-length release pins."""
    edits = [line for line in file.get("patch", "").splitlines() if line.startswith(("+", "-"))]
    if not edits or len(edits) != file["changes"]:
        return False
    old, new = [], []
    for line in edits:
        match = PIN.fullmatch(line)
        if not match:
            return False
        (old if line.startswith("-") else new).append(match.group(1, 2))
    return old == new


def allowed_files(branch: str, files: list[dict]) -> bool:
    if not files or any(f["status"] != "modified" for f in files):
        return False
    paths = {f["filename"] for f in files}
    if branch.startswith("dependabot/npm_and_yarn/"):
        return paths in (
            {"site/package-lock.json"},
            {"site/package.json", "site/package-lock.json"},
        )
    if branch.startswith("dependabot/pip/"):
        return paths == {"pyproject.toml"}
    if branch.startswith("dependabot/github_actions/"):
        return all(
            re.fullmatch(r"\.github/workflows/[\w-]+\.yml", f["filename"]) and pins_only(f)
            for f in files
        )
    return False


def eligible(run: dict, pr: dict, commits: list[dict], files: list[dict]) -> bool:
    """Bind the tested revision to one signed bot commit and a narrow file set."""
    if len(commits) != 1 or pr["commits"] != 1 or len(files) != pr["changed_files"]:
        return False
    commit = commits[0]
    return (
        run["event"] == "pull_request"
        and run["path"] == ".github/workflows/ci.yml"
        and run["conclusion"] == "success"
        and run["actor"]["login"] == pr["user"]["login"] == commit["author"]["login"] == BOT
        and commit["commit"]["verification"]["verified"] is True
        and pr["state"] == "open"
        and not pr["draft"]
        and pr["base"]["ref"] == "main"
        and pr["base"]["repo"]["full_name"] == pr["head"]["repo"]["full_name"] == REPO
        and run["head_repository"]["full_name"] == REPO
        and run["head_branch"] == pr["head"]["ref"]
        and run["head_sha"] == pr["head"]["sha"] == commit["sha"]
        and allowed_files(run["head_branch"], files)
        and compatible(commit["commit"]["message"])
    )


def ready(view: dict, sha: str) -> bool:
    """Wait for all checks, even when branch protection does not require them."""
    checks = view["statusCheckRollup"]
    return (
        view["headRefOid"] == sha
        and view["mergeStateStatus"] == "CLEAN"
        and view["reviewDecision"] in ("", "APPROVED")
        and not any(r["state"] == "CHANGES_REQUESTED" for r in view["latestReviews"])
        and any(
            c.get("workflowName") == "CI"
            and c.get("name") == "test"
            and c.get("conclusion") == "SUCCESS"
            for c in checks
        )
        and all(
            c.get("state") == "SUCCESS"
            or (c.get("status") == "COMPLETED" and c.get("conclusion") in {"SUCCESS", "NEUTRAL"})
            for c in checks
        )
    )


def gh(*args: str) -> dict | list:
    return json.loads(subprocess.check_output(["gh", *args], timeout=30))


def main() -> None:
    run = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())["workflow_run"]
    if len(run["pull_requests"]) != 1:
        print("No unique pull request for this CI run.")
        return
    number = run["pull_requests"][0]["number"]
    path = f"repos/{REPO}/pulls/{number}"
    sha = run["head_sha"]
    if not eligible(run, gh("api", path), gh("api", f"{path}/commits"), gh("api", f"{path}/files")):
        print(f"Leaving #{number} for review.")
        return

    fields = "headRefOid,mergeStateStatus,reviewDecision,latestReviews,statusCheckRollup"
    for _ in range(20):
        view = gh("pr", "view", str(number), "--repo", REPO, "--json", fields)
        if ready(view, sha):
            result = gh(
                "api", "-X", "PUT", f"{path}/merge", "-f", f"sha={sha}", "-f", "merge_method=squash"
            )
            if not result["merged"]:
                raise RuntimeError(f"Could not merge #{number}")
            with Path(os.environ["GITHUB_OUTPUT"]).open("a") as output:
                print("merged=true", file=output)
            print(f"Merged #{number} at {result['sha']}.")
            return
        if view["headRefOid"] != sha or view["mergeStateStatus"] in {"DIRTY", "BLOCKED"}:
            break
        time.sleep(15)
    print(f"Checks or reviews did not clear for #{number}. Leaving it open.")


if __name__ == "__main__":
    main()
