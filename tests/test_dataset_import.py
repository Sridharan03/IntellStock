import unittest

from app.dataset_import import parse_csv_rows, validate_dataset


class DatasetImportFormatTests(unittest.TestCase):
    def test_excel_style_headers_and_currency_values_are_accepted(self):
        csv_text = "\n".join(
            [
                "SKU,Product Name,Category,Selling Price,Current Stock,Warehouse Name,Supplier Name",
                "LED-1,String Lights,Festival Decoration,\"₹1,250\",80,Warehouse A,HomeGlow",
            ]
        )
        report = validate_dataset(csv_text)
        self.assertTrue(report["valid"], report["errors"])
        self.assertEqual(report["valid_rows"], 1)

    def test_day_month_dates_normalize_without_failing_validation(self):
        csv_text = "\n".join(
            [
                "sku,product_name,category,selling_price,current_stock,warehouse_name,supplier_name,start_date",
                "MUG-1,Festive Mug,Home,125,40,Warehouse D,HomeGlow,20/10/2026",
            ]
        )
        report = validate_dataset(csv_text)
        self.assertTrue(report["valid"], report["errors"])
        columns, rows = parse_csv_rows(csv_text)
        self.assertIn("start_date", columns)
        self.assertEqual(rows[0]["sku"], "MUG-1")


if __name__ == "__main__":
    unittest.main()
