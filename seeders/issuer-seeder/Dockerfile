FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

RUN apt-get update && apt-get install -y --no-install-recommends libnss-resolve && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
COPY web/requirements.txt web/
RUN pip install --no-cache-dir -r requirements.txt -r web/requirements.txt

COPY initialize_issuer.py .
COPY web/ web/

RUN mkdir -p definitions/attestations \
             definitions/credentials \
             definitions/participants

CMD ["python", "initialize_issuer.py", "--sync"]
