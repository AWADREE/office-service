# Templates Directory

Place your DOCX template files here and register them in `templates.json`.

Example entry:

```json
{
  "employment_contract_v1": {
    "file": "employment_contract_v1.docx",
    "required": ["employeeName", "position", "startDate"]
  }
}
```

Required array is optional but helps pre-validate data.
