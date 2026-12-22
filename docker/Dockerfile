# syntax=docker/dockerfile:1
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app

# Dependencies first, so code edits don't invalidate this layer.
COPY pyproject.toml ./
RUN mkdir -p src/almaktab && touch src/almaktab/__init__.py \
 && pip install ".[dev]" && pip uninstall -y almaktab

COPY src ./src
RUN pip install --no-deps -e .

RUN useradd --create-home app
USER app
CMD ["almaktab", "--help"]
