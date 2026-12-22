# syntax=docker/dockerfile:1
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_DEFAULT_TIMEOUT=60 PIP_RETRIES=10
WORKDIR /app

# Dependencies first, so code edits don't invalidate this layer. The cache mount keeps downloads
# between builds (outside the image), so a build cut off by a bad connection resumes.
COPY pyproject.toml ./
RUN --mount=type=cache,target=/root/.cache/pip mkdir -p src/almaktab && touch src/almaktab/__init__.py \
 && pip install ".[dev]" && pip uninstall -y almaktab

COPY src ./src
RUN --mount=type=cache,target=/root/.cache/pip pip install --no-deps -e .

RUN useradd --create-home app
USER app
CMD ["almaktab", "--help"]
