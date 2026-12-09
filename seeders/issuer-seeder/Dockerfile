# SPDX-License-Identifier: Apache-2.0

FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends libnss-resolve && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY initialize_issuer.py .

# Ship the Apache-2.0 license and NOTICE with the image. The files live in
# the repository root, outside this build context: pass it as the named
# context "repo" (docker build --build-context repo=. ...).
COPY --from=repo LICENSE NOTICE.md /licenses/
LABEL org.opencontainers.image.licenses="Apache-2.0"

RUN mkdir -p definitions/attestations \
             definitions/credentials \
             definitions/participants

CMD ["python", "initialize_issuer.py", "--sync"]
