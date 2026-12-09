from __future__ import annotations

import json

import httpx
import pytest
from pydantic import SecretStr

from inference.claude_analyzer import ClaudeAnalyzer
from inference.provider_moderation import ProviderModerationError


def analyzer():
    def unreachable(request):  # pragma: no cover - _parse never calls the network
        raise AssertionError("no network in parser tests")

    return ClaudeAnalyzer(
        api_key=SecretStr("synthetic-not-a-key"),
        system_prompt="synthetic",
        model_bundle_version="claude-test-v1",
        inference_policy_version="claude-inference-test",
        transport=httpx.MockTransport(unreachable),
    )


def answer(decision, reasons=(), emotion=None, score=None, rules=()):
    return json.dumps(
        {
            "schema_version": "1",
            "decision": decision,
            "reason_codes": list(reasons),
            "policy_rule_ids": list(rules),
            "emotion": emotion,
            "emotion_score": score,
        }
    )


def test_uncertain_text_is_published_as_neutral():
    result = analyzer()._parse(answer("UNCERTAIN", ["INSUFFICIENT_CONTEXT"], rules=["CP10"]), False)
    assert result.safety.verdict == "ALLOW" and result.safety.reason_codes == []
    assert result.emotion.label == "NEUTRAL" and result.emotion.score is None


@pytest.mark.parametrize("emotion", [None, "SOMETHING_ELSE"])
def test_allowed_text_without_a_known_mood_becomes_neutral(emotion):
    result = analyzer()._parse(answer("ALLOW", emotion=emotion, score=0.4), False)
    assert result.safety.verdict == "ALLOW"
    assert result.emotion.label == "NEUTRAL" and result.emotion.score is None


def test_known_mood_is_kept():
    result = analyzer()._parse(answer("ALLOW", emotion="JOY", score=0.9), False)
    assert result.emotion.label == "JOY" and result.emotion.score == 0.9


def test_clear_violations_stay_blocked():
    result = analyzer()._parse(answer("BLOCK", ["OTHER_UNSAFE"], rules=["CP06"]), False)
    assert result.safety.verdict == "BLOCK" and result.safety.reason_codes == ["OTHER_UNSAFE"]
    assert result.emotion is None


def test_masked_personal_information_is_blocked_even_when_uncertain():
    result = analyzer()._parse(answer("UNCERTAIN", ["OUT_OF_DOMAIN"], rules=["CP10"]), True)
    assert result.safety.verdict == "BLOCK" and result.safety.reason_codes == ["PERSONAL_INFORMATION"]


def test_malformed_answer_still_fails_closed():
    with pytest.raises(ProviderModerationError):
        analyzer()._parse("not json", False)
    with pytest.raises(ProviderModerationError):
        analyzer()._parse(answer("MAYBE"), False)
