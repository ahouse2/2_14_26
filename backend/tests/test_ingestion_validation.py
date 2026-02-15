from backend.app.services.ingestion import IngestionService


def test_recompute_validation_metrics_for_mixed_documents() -> None:
    service = IngestionService.__new__(IngestionService)
    job_record = {
        "documents": [
            {
                "id": "doc-1",
                "type": "text",
                "metadata": {"source_type": "local"},
            },
            {
                "id": "doc-2",
                "type": "image",
                "metadata": {"source_type": "courtlistener", "ocr_engine": "tesseract"},
            },
            {
                "id": "doc-3",
                "type": "pdf",
                "metadata": {"source_type": "local"},
            },
        ],
        "status_details": {
            "ingestion": {"documents": 3, "skipped": [{"path": "skip/a.txt", "reason": "unchanged_checksum"}]},
        },
    }

    IngestionService._recompute_validation(service, job_record)
    validation = job_record["status_details"]["validation"]

    assert validation["total_files"] == 4
    assert validation["processed_files"] == 3
    assert validation["skipped_files"] == 1
    assert validation["coverage_ratio"] == 0.75
    assert validation["ocr_required"] == 2
    assert validation["ocr_completed"] == 1
    assert validation["ocr_pending"] == 1
    assert validation["ocr_completion_ratio"] == 0.5
    assert validation["by_source"] == {"local": 2, "courtlistener": 1}


def test_recompute_validation_defaults_when_empty() -> None:
    service = IngestionService.__new__(IngestionService)
    job_record = {"status_details": {"ingestion": {"documents": 0, "skipped": []}}, "documents": []}

    IngestionService._recompute_validation(service, job_record)
    validation = job_record["status_details"]["validation"]

    assert validation["total_files"] == 0
    assert validation["processed_files"] == 0
    assert validation["skipped_files"] == 0
    assert validation["coverage_ratio"] == 0.0
    assert validation["ocr_required"] == 0
    assert validation["ocr_completed"] == 0
    assert validation["ocr_pending"] == 0
    assert validation["ocr_completion_ratio"] == 1.0
    assert validation["by_source"] == {}
