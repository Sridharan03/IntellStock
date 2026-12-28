import re
import unittest
from pathlib import Path

from run import verify_password


ROOT = Path(__file__).resolve().parents[1]


class SecurityAndFrontendContractTests(unittest.TestCase):
    def test_seeded_password_format_is_verifiable_without_plaintext(self):
        password = "test-password"
        import hashlib

        salt = b"0123456789abcdef"
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 200_000).hex()
        stored = f"pbkdf2_sha256$200000${salt.hex()}${digest}"
        self.assertTrue(verify_password(password, stored))
        self.assertFalse(verify_password("wrong", stored))

    def test_frontend_contains_upload_and_dashboard_contracts(self):
        source = (ROOT / "static" / "app.js").read_text(encoding="utf-8")
        self.assertIn('id="dataset-browse"', source)
        self.assertIn('id="dataset-import"', source)
        self.assertIn('href: "/dashboard"', source)
        self.assertRegex(source, re.compile(r"/api/dashboard"))


if __name__ == "__main__":
    unittest.main()
