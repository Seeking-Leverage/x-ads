# Business metrics

Import a local CSV export from a billing or CRM tool. Do not commit files that contain customer emails, phone numbers, names, or addresses.

`bin/import-metrics acme-corp --csv clients/acme-corp/business-metrics/sample-metrics.csv` writes `imported.json`, which `bin/report` joins to read-only X metrics.

Map columns in `metrics-map.yaml`. The sample uses placeholder campaign and ad-group ids only.
