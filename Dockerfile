FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/*
# Agent chạy bằng user thường (không phải root) cho an toàn hơn
RUN useradd -m agent
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY agent.py server.py ./
COPY static ./static
RUN mkdir -p workspace && chown -R agent:agent /app
USER agent
ENV PORT=8000
EXPOSE 8000
CMD ["python", "server.py"]
