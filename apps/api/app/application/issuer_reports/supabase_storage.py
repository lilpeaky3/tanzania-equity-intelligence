"""Private Supabase Storage adapter. Bucket must be pre-created as private."""
from __future__ import annotations

import logging
import os
from collections.abc import Callable
from urllib.parse import quote

import httpx

from .malware_scanning import ClamAVScanner, EvidenceRejected


logger = logging.getLogger(__name__)


class SupabasePrivateEvidenceStore:
    def __init__(self, malware_scan: Callable[[bytes], bool] | None = None) -> None:
        self.base_url=os.getenv("SUPABASE_URL","").rstrip("/")
        self.service_key=os.getenv("SUPABASE_SERVICE_ROLE_KEY","")
        self.bucket=os.getenv("TEI_EVIDENCE_BUCKET","tei-evidence-private")
        self._scanner = ClamAVScanner.from_env()
        self._malware_scan = malware_scan or (self._scanner.scan if self._scanner else None)
        if not self.base_url or not self.service_key:
            raise RuntimeError("Supabase Storage credentials are required.")
        if not self.bucket or "/" in self.bucket:
            raise RuntimeError("TEI_EVIDENCE_BUCKET must be a bucket name.")

    def put(self,key:str,content:bytes)->None:
        if self._malware_scan is None:
            raise RuntimeError("Evidence uploads are disabled until a malware scanner is configured.")
        if not self._malware_scan(content):
            raise EvidenceRejected("Evidence upload rejected by malware scanning.")
        try:
            self._verify_private_bucket()
        except httpx.HTTPError as exc:
            raise RuntimeError("Private evidence storage could not be reached.") from exc
        try:
            self._request("POST",key,content)
        except httpx.HTTPError as exc:
            # The file may have arrived even though the answer did not, so remove it.
            try:
                self.delete(key)
            except (httpx.HTTPError, RuntimeError):
                logger.error("Could not confirm removal of evidence object %s after a failed upload.", key)
            raise RuntimeError("Private evidence storage did not confirm the upload.") from exc

    def delete(self,key:str)->None:
        self._request("DELETE",key,None)

    def check_ready(self) -> dict[str, bool]:
        """Check scanner and private bucket independently for accurate readiness."""
        scanner_ready = self._scanner.ping() if self._scanner is not None else False
        private_bucket_ready = False
        try:
            self._verify_private_bucket()
            private_bucket_ready = True
        except (httpx.HTTPError, RuntimeError, ValueError):
            pass
        return {"private_bucket": private_bucket_ready, "malware_scanner": scanner_ready}

    def _verify_private_bucket(self) -> None:
        url = f"{self.base_url}/storage/v1/bucket/{quote(self.bucket, safe='')}"
        headers = {"apikey": self.service_key, "Authorization": f"Bearer {self.service_key}"}
        response = httpx.get(url, headers=headers, timeout=10.0)
        if response.status_code != 200:
            raise RuntimeError(f"Could not verify private evidence bucket ({response.status_code}).")
        try:
            bucket = response.json()
        except ValueError:
            raise RuntimeError("Private evidence bucket metadata was not valid JSON.") from None
        if bucket.get("public") is not False:
            raise RuntimeError("Evidence bucket must be private; public buckets are rejected.")

    def _request(self,method:str,key:str,content:bytes|None)->None:
        if key.startswith("/") or ".." in key.split("/") or chr(92) in key:
            raise ValueError("Invalid private evidence object key.")
        url=f"{self.base_url}/storage/v1/object/{quote(self.bucket,safe='')}/{quote(key,safe='/')}"
        headers={"apikey":self.service_key,"Authorization":f"Bearer {self.service_key}"}
        if method=="POST":
            # The bucket accepts only these two types, and the service has already checked the bytes.
            headers["Content-Type"]="application/pdf" if (content or b"").startswith(b"%PDF-") else "text/csv"
            headers["x-upsert"]="false"
        response=httpx.request(method,url,headers=headers,content=content,timeout=30.0)
        if response.status_code not in (200,201,204):
            raise RuntimeError(f"Private evidence storage operation failed ({response.status_code}).")
