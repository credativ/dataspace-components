# SPDX-License-Identifier: Apache-2.0

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends libnss-resolve && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY initialize_issuer.py .

RUN mkdir -p definitions/attestations \
             definitions/credentials \
             definitions/participants

CMD ["python", "initialize_issuer.py", "--sync"]
