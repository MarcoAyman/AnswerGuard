import json
import shutil

from fastapi.testclient import TestClient

from answerguard import cli
from answerguard.api import create_app
from answerguard.export import N_ASK, snapshot_refs, write_export
from answerguard.jobs import Jobs
from answerguard.models import load_settings
from answerguard.runner import Paths, run
from fakes import copy_repo, guarantee_provider


def make_repo(tmp_path, n_ask):
    """A fresh-clone-like repo: the committed example eval run, no eval under runs/, and n_ask finished ask runs."""
    root = copy_repo(tmp_path / "repo")
    paths = Paths.at(root)
    settings = load_settings(paths.settings)
    eval_dir = run("eval", paths, settings, guarantee_provider())
    shutil.copytree(eval_dir, root / "docs/results/example_run")
    shutil.rmtree(eval_dir)
    asks = [run("ask", paths, settings, guarantee_provider(), question=f"Question {i}?") for i in range(n_ask)]
    return root, asks


def example_id(root):
    return json.loads((root / "docs/results/example_run/stage6-evaluate/metrics.json").read_text())["run_id"]


def test_export_bodies_equal_the_api_bodies(tmp_path):
    root, _ = make_repo(tmp_path, 2)
    paths = Paths.at(root)
    out = write_export(paths, env={})
    jobs = Jobs(paths, load_settings(paths.settings), env={}, http_get=None)
    client = TestClient(create_app(paths, jobs=jobs), base_url="http://127.0.0.1")

    def file(rel):
        return json.loads((out / rel).read_text(encoding="utf-8"))

    for rel, url in (
        ("models.json", "/api/models"),
        ("dataset.json", "/api/dataset"),
        ("runs.json", "/api/runs"),
        ("audit.json", "/api/audit"),
    ):
        assert file(rel) == client.get(url).json(), rel
    runs = file("runs.json")
    assert len(runs) == 3
    assert sorted(p.name for p in (out / "runs").iterdir()) == sorted(f"{r['id']}.json" for r in runs)
    for r in runs:
        assert file(f"runs/{r['id']}.json") == client.get(f"/api/runs/{r['id']}").json()
    assert set(file("meta.json")) == {"exported_at", "git_sha"}


def test_export_keeps_the_example_and_the_newest_finished_asks(tmp_path):
    root, asks = make_repo(tmp_path, N_ASK + 1)
    runs = root / "runs"
    names = [f"20261216-10000{i}_ask" for i in range(N_ASK + 1)]
    for d, name in zip(asks, names, strict=True):
        d.rename(runs / name)
    shutil.rmtree(runs / names[-1] / "stage5-decide")  # the newest ask never finished
    ids = [r.id for r in snapshot_refs(Paths.at(root), root / "docs/results/example_run")]
    assert ids == [example_id(root), names[2], names[1], names[0]]  # newest first: the example was made today


def test_export_leaves_out_ask_runs_that_did_not_record_their_prompts(tmp_path):
    # Ask runs made before the prompt split have no stage2-advise/requests.jsonl in their manifest: they stay local.
    root, asks = make_repo(tmp_path, 2)
    old = asks[0].rename(root / "runs/20261216-100000_ask")
    new = asks[1].rename(root / "runs/20261216-110000_ask")
    manifest_path = old / "stage2-advise/manifest.json"
    manifest = json.loads(manifest_path.read_text())
    manifest["outputs"] = [o for o in manifest["outputs"] if not o["path"].endswith("requests.jsonl")]
    manifest_path.write_text(json.dumps(manifest))
    (old / "stage2-advise/requests.jsonl").unlink()
    ids = [r.id for r in snapshot_refs(Paths.at(root), root / "docs/results/example_run")]
    assert ids == [example_id(root), new.name]


def test_export_starts_from_an_empty_folder(tmp_path):
    root, _ = make_repo(tmp_path, 1)
    stale = root / "web/public/data/runs/20200101-000000_ask.json"
    stale.parent.mkdir(parents=True)
    stale.write_text("{}")
    write_export(Paths.at(root), env={})
    assert not stale.exists()


def test_cli_export(tmp_path, monkeypatch, capsys):
    root, _ = make_repo(tmp_path, 1)
    monkeypatch.chdir(root)
    monkeypatch.delenv("NVIDIA_API_KEY", raising=False)
    assert cli.main(["export"]) == 0
    assert "console snapshot written to web/public/data" in capsys.readouterr().out
    assert len(json.loads((root / "web/public/data/runs.json").read_text())) == 2
