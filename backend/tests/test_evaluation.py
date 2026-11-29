import unittest

from backend.evaluation import evaluation_plan, load_rubric, score

RUBRIC = {
    "main_diagnosis": {"name": "Lyme disease", "accepted": ["Lyme"], "partial": []},
    "findings": [
        {"id": "tick", "label": "Tick bite", "kind": "key", "difficulty": 3, "points": 10, "criteria": "tick"},
        {"id": "fever", "label": "Fever", "kind": "key", "difficulty": 1, "points": 10, "criteria": "fever"},
        {"id": "leg", "label": "Leg examined", "kind": "key", "difficulty": 2, "points": 20, "action": "right_leg"},
        {"id": "knee", "label": "Knee", "kind": "side", "difficulty": 1, "points": 5, "criteria": "knee"},
    ],
}


def consultation(**extra):
    base = {
        "status": "evaluation", "elapsed_seconds": 600, "diagnosis": "Lyme disease", "next_steps": "",
        "transcript": [
            {"role": "user", "text": "Hello", "created_at": 1000},
            {"role": "assistant", "text": "I have a fever", "created_at": 1010},
            # A paused session of an hour must not stretch the timeline.
            {"role": "user", "text": "Any ticks?", "created_at": 4600},
            {"role": "assistant", "text": "Yes, on my thigh", "created_at": 4610},
        ],
        "emotion_events": [{"emotion": "neutral", "sequence": 1, "created_at": 1005},
                           {"emotion": "surprised", "sequence": 2, "created_at": 4612}],
        "diagnostic_events": [{"action_id": "right_leg", "label": "Examine right leg", "status": "completed",
                               "created_at": 4620}],
    }
    return {**base, **extra}


def assessment(**extra):
    return {"findings": [{"id": "tick", "found": True, "line": 3}, {"id": "fever", "found": True, "line": 1},
                         {"id": "knee", "found": False, "line": -1}],
            "diagnosis": {"verdict": "correct", "comment": "Spot on"},
            "factors": {"professionalism": {"score": 80, "comment": "ok"}, "empathy": {"score": 70, "comment": "ok"}},
            "summary": "Good job.", **extra}


class EvaluationTests(unittest.TestCase):
    def test_scores_points_timeline_and_compresses_pauses(self):
        result = score(consultation(), RUBRIC, assessment())
        self.assertEqual(result["findings_score"], 100)
        self.assertEqual(result["diagnosis"]["score"], 100)
        self.assertEqual(result["bonus"], 0)
        self.assertEqual(result["factors"]["speed"]["score"], 100)
        self.assertLess(result["timeline"]["duration"], 200)
        times = {f["id"]: f["t"] for f in result["findings"]}
        self.assertLess(times["fever"], times["tick"])
        self.assertLessEqual(times["tick"], times["leg"])
        self.assertEqual(result["timeline"]["progress"][-1]["pct"], 100)
        self.assertEqual([e["emotion"] for e in result["timeline"]["emotions"]], ["neutral", "surprised"])

    def test_penalties_bonus_and_missing_findings(self):
        events = [{"action_id": "right_leg", "label": "Examine right leg", "status": "denied", "created_at": 1020}]
        answer = assessment(findings=[{"id": "knee", "found": True, "line": 0}])
        result = score(consultation(diagnostic_events=events, patient_left={"reason": "x"}), RUBRIC, answer)
        self.assertEqual(result["findings_score"], 0)
        self.assertEqual(result["bonus"], result["bonus_max"])
        self.assertEqual(result["factors"]["professionalism"]["score"], 50)
        self.assertEqual(result["factors"]["professionalism"]["penalties"]["unconsented_examinations"], 1)

    def test_rejects_malformed_assessments(self):
        for bad in (None, assessment(diagnosis={"verdict": "maybe"}), assessment(factors={"empathy": {"score": 1}})):
            with self.assertRaises(ValueError):
                score(consultation(), RUBRIC, bad)

    def test_plan_lists_only_judged_findings_and_numbers_the_transcript(self):
        plan = evaluation_plan(consultation(), RUBRIC)
        ids = plan["schema"]["schema"]["properties"]["findings"]["items"]["properties"]["id"]["enum"]
        self.assertEqual(ids, ["tick", "fever", "knee"])
        self.assertIn("[3] Patient: Yes, on my thigh", plan["input"])

    def test_shipped_rubrics_are_valid(self):
        for persona in ("mia-wagner", "tobias-jage"):
            self.assertIsNotNone(load_rubric(persona), persona)
        self.assertIsNone(load_rubric("../secret"))


if __name__ == "__main__":
    unittest.main()
