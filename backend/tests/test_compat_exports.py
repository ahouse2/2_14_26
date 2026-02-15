from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app.api.compat import router as compat_router
from backend.app.api.evidence_binders import router as binder_router


def _make_client() -> TestClient:
    app = FastAPI()
    app.include_router(compat_router)
    return TestClient(app)


def _make_binder_client() -> TestClient:
    app = FastAPI()
    app.include_router(binder_router)
    return TestClient(app)


def test_timeline_storyboard_and_export() -> None:
    with _make_client() as client:
        storyboard = client.get("/timeline/storyboard")
        assert storyboard.status_code == 200
        storyboard_payload = storyboard.json()
        assert "generated_at" in storyboard_payload
        assert isinstance(storyboard_payload.get("scenes"), list)

        export_response = client.post(
            "/timeline/export",
            json={
                "format": "md",
                "case_id": "alpha-42",
                "risk_band": "high",
                "storyboard": True,
            },
        )
        assert export_response.status_code == 200
        export_payload = export_response.json()
        assert export_payload["format"] == "md"
        assert export_payload["download_url"].startswith("/timeline/export/")

        download = client.get(export_payload["download_url"])
        assert download.status_code == 200
        assert b"Timeline Export" in download.content


def test_storyboard_web_export() -> None:
    with _make_client() as client:
        export_response = client.post(
            "/timeline/storyboard/export",
            json={
                "case_id": "beta-007",
                "risk_band": "high",
                "limit": 5,
            },
        )
        assert export_response.status_code == 200
        export_payload = export_response.json()
        assert export_payload["format"] == "html"
        assert export_payload["download_url"].startswith("/timeline/export/")

        download = client.get(export_payload["download_url"])
        assert download.status_code == 200
        assert b"AI-Driven Legal Discovery Storyboard" in download.content
        assert b"Case: beta-007" in download.content


def test_presentation_export_and_download() -> None:
    with _make_client() as client:
        export_response = client.post(
            "/presentation/export",
            json={
                "format": "html",
                "binder_name": "Trial Binder A",
                "phase": "Cross",
                "presenter_notes": "Lead with contradiction timeline.",
                "items": [
                    {
                        "document_id": "EXH-001",
                        "name": "Surveillance Still",
                        "description": "Timestamped frame from lobby camera.",
                        "added_at": "2026-02-13T10:00:00Z",
                        "citations": ["DEP-042"],
                    }
                ],
            },
        )
        assert export_response.status_code == 200
        export_payload = export_response.json()
        assert export_payload["format"] == "html"
        assert export_payload["download_url"].startswith("/presentation/export/")

        download = client.get(export_payload["download_url"])
        assert download.status_code == 200
        assert b"Trial Binder A" in download.content


def test_visual_aid_generation_hooks() -> None:
    with _make_client() as client:
        image_response = client.post(
            "/presentation/visual-aid/generate",
            json={
                "case_id": "CASE-042",
                "exhibit_title": "EXH-B-119",
                "prompt": "Highlight contradiction with deposition timeline.",
                "format": "image",
            },
        )
        assert image_response.status_code == 200
        image_payload = image_response.json()
        assert image_payload["asset_url"].startswith("/presentation/visual-aid/")
        image_asset = client.get(image_payload["asset_url"])
        assert image_asset.status_code == 200
        assert b"<svg" in image_asset.content

        video_response = client.post(
            "/presentation/visual-aid/generate",
            json={
                "case_id": "CASE-042",
                "exhibit_title": "EXH-B-119",
                "prompt": "Create a video storyboard for cross examination.",
                "format": "video",
            },
        )
        assert video_response.status_code == 200
        video_payload = video_response.json()
        video_asset = client.get(video_payload["asset_url"])
        assert video_asset.status_code == 200
        assert b"Visual Aid Video Storyboard" in video_asset.content


def test_missing_export_returns_404() -> None:
    with _make_client() as client:
        response = client.get("/presentation/export/missing-export-id")
        assert response.status_code == 404


def test_evidence_binder_crud() -> None:
    with _make_binder_client() as client:
        create_response = client.post(
            "/evidence-binders",
            json={"name": "Cross Exhibit Queue", "description": "Priority contradiction exhibits."},
        )
        assert create_response.status_code == 201
        binder = create_response.json()
        binder_id = binder["id"]

        add_item_response = client.post(
            f"/evidence-binders/{binder_id}/items",
            json={
                "document_id": "EXH-B-119",
                "name": "Witness Thompson Memo",
                "description": "Internal memo contradicting deposition.",
                "added_at": "2026-02-13T12:15:00Z",
                "citations": ["DEP-042", "EXH-B-119"],
            },
        )
        assert add_item_response.status_code == 200
        updated = add_item_response.json()
        assert len(updated["items"]) == 1
        assert updated["items"][0]["document_id"] == "EXH-B-119"
        assert updated["items"][0]["citations"] == ["DEP-042", "EXH-B-119"]
