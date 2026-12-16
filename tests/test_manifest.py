import hashlib
import json

import pytest

from answerguard.manifest import read_jsonl, stage, write_jsonl
from answerguard.models import StageManifest


def test_stage_writes_an_ok_manifest(tmp_path):
    data = write_jsonl(tmp_path / "data" / "in.jsonl", [{"a": 1}, {"a": 2}])
    run_dir = tmp_path / "runs" / "20261216-120000_eval"
    with stage(run_dir, 2, tmp_path, [data]) as st:
        st.outputs.append(write_jsonl(st.dir / "answers.jsonl", [{"x": 1}]))
        st.counts = {"answers": 1}
        st.provider, st.model = "fake", "fake-model"
    m = StageManifest.model_validate_json((run_dir / "stage2-advise" / "manifest.json").read_text())
    assert (m.stage, m.status, m.counts, m.provider) == ("stage2-advise", "ok", {"answers": 1}, "fake")
    assert (m.inputs[0].path, m.inputs[0].rows) == ("data/in.jsonl", 2)
    assert m.inputs[0].sha256 == hashlib.sha256(data.read_bytes()).hexdigest()
    assert (m.outputs[0].path, m.outputs[0].rows) == ("stage2-advise/answers.jsonl", 1)
    assert m.git_sha  # "unknown" outside a git repository


def test_stage_writes_a_failed_manifest_and_reraises(tmp_path):
    run_dir = tmp_path / "run"
    with pytest.raises(RuntimeError), stage(run_dir, 4, tmp_path):
        raise RuntimeError("boom")
    assert json.loads((run_dir / "stage4-judge" / "manifest.json").read_text())["status"] == "failed"


def test_jsonl_roundtrip(tmp_path):
    rows = [{"a": 1}, {"b": [1, 2]}]
    assert read_jsonl(write_jsonl(tmp_path / "x.jsonl", rows)) == rows
