import unittest

from raspberry_pi.jalnikaas_pi5_bench import (
    DEFAULT_CONFIG,
    distance_to_water_level_cm,
    evaluate_bench_thresholds,
)


class BenchReadingTests(unittest.TestCase):
    def test_distance_converts_to_depth_and_clamps_below_bed(self):
        self.assertEqual(distance_to_water_level_cm(16.2, 20.0), 3.8)
        self.assertEqual(distance_to_water_level_cm(21.0, 20.0), 0.0)
        self.assertIsNone(distance_to_water_level_cm(None, 20.0))

    def test_box_threshold_boundaries(self):
        cases = [
            (2.99, 5.0, "RED_ALERT", "GREEN_ALERT", False, True),
            (3.0, 5.0, "NO_ALERT_BAND", "GREEN_ALERT", True, False),
            (3.01, 4.49, "GREEN_ALERT", "RED_ALERT", False, True),
            (4.5, 4.5, "GREEN_ALERT", "GREEN_ALERT", True, False),
            (4.51, 7.01, "NO_ALERT_BAND", "NO_ALERT_BAND", False, False),
        ]
        for level_a, level_b, status_a, status_b, green, red in cases:
            with self.subTest(level_a=level_a, level_b=level_b):
                result = evaluate_bench_thresholds(level_a, level_b, DEFAULT_CONFIG)
                self.assertTrue(result["boxAStatus"].startswith(status_a))
                self.assertTrue(result["boxBStatus"].startswith(status_b))
                self.assertEqual(result["greenLedOn"], green)
                self.assertEqual(result["redLedOn"], red)
                self.assertEqual(result["buzzerOn"], red)

    def test_one_valid_green_sensor_can_indicate_while_other_is_faulted(self):
        result = evaluate_bench_thresholds(None, 5.0, DEFAULT_CONFIG)
        self.assertTrue(result["sensorFault"])
        self.assertEqual(result["boxAStatus"], "FAULT")
        self.assertTrue(result["greenLedOn"])
        self.assertFalse(result["redLedOn"])
        self.assertFalse(result["buzzerOn"])


if __name__ == "__main__":
    unittest.main()
