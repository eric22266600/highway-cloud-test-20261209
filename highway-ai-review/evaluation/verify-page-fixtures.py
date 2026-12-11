"""Verify the independent PDF fixtures and answer references without querying a model."""

import hashlib
import json
import re
import unicodedata
from pathlib import Path

from pypdf import PdfReader


def read_json(file):
    return json.loads(file.read_text(encoding="utf-8-sig"))


def normalize(text):
    return " ".join(unicodedata.normalize("NFC", text).split())


def verify(folder):
    manifest = read_json(folder / "manifest.json")
    expectations = read_json(folder / "page-expectations.json")
    truth = read_json(folder / "ground-truth.json")
    documents = {entry["caseId"]: entry for entry in expectations["documents"]}
    assert expectations["corpusId"] == truth["corpusId"] == manifest["corpusId"]
    assert set(documents) == {entry["caseId"] for entry in manifest["documents"]}

    indexed_text = {}
    total_pages = 0
    for entry in [manifest["contract"], *manifest["documents"]]:
        pdf = folder / "pdfs" / entry["file"]
        assert hashlib.sha256(pdf.read_bytes()).hexdigest() == entry["sha256"], pdf
        reader = PdfReader(pdf)
        assert len(reader.pages) == entry["pages"], pdf
        total_pages += len(reader.pages)
        if "caseId" not in entry:
            continue

        case_id = entry["caseId"]
        expected = documents[case_id]
        text = [page.extract_text() for page in reader.pages]
        assert all(normalize(page) for page in text), case_id
        footer_labels = []
        for page in text:
            matched = re.findall(r"^\s*印刷頁標[：:]\s*([^\n\r]+)", page, flags=re.MULTILINE)
            assert len(matched) <= 1, case_id
            footer_labels.append(normalize(matched[0]) if matched else None)
        assert footer_labels == expected["printedLabels"], (case_id, footer_labels)
        labels = reader.page_labels if "/PageLabels" in reader.root_object else None
        assert labels == expected["pdfMetadataLabels"], (case_id, labels)
        indexed_text[case_id] = [normalize(page) for page in text]

    for probe in expectations["checks"]:
        query = normalize(probe["query"])
        pages = indexed_text[probe["caseId"]]
        matches = [index for index, page in enumerate(pages, 1) if query in page]
        assert matches == probe["expectedPhysicalPages"], (probe["caseId"], matches)
        assert ("located" if len(matches) == 1 else "unresolved") == probe["decision"]

    for case in truth["cases"]:
        for defect in case["defects"]:
            if defect["pages"] == [0]:
                continue
            quote = normalize(defect["evidence"])
            text = indexed_text[case["caseId"]]
            assert all(quote in text[page - 1] for page in defect["pages"]), defect["issueKey"]

    print(f"PASS: {len(documents)} review PDFs, 1 contract, {total_pages} pages, "
          f"{len(expectations['checks'])} evidence queries")


if __name__ == "__main__":
    verify(Path(__file__).resolve().parent / "corpus" / "page-index-v1")
