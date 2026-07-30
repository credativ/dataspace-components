FROM python:3.11-slim

WORKDIR /app

# Install dependencies
COPY requirements.txt requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Copy application code
COPY . web/

# Copy definitions (credential request templates)
#COPY definitions/ definitions/

# Ensure the requests directory exists
RUN mkdir -p definitions/requests

EXPOSE 8001

# Optional env vars: CLIENT_CERT, CLIENT_KEY, CLIENT_KEY_PASSWORD
ENV PYTHONUNBUFFERED=1

CMD ["uvicorn", "web.main:app", "--host", "0.0.0.0", "--port", "8001"]
