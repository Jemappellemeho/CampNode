"""Load and check the topic configuration (config/<topic>.yaml)."""
from __future__ import annotations

import hashlib
from pathlib import Path

import yaml

QUIZ_LAB_DIR = Path(__file__).resolve().parent.parent
CONFIG_DIR = QUIZ_LAB_DIR / "config"

REQUIRED = {
    "topic": str,
    "source": dict,
    "section_list_version": str,
    "unit_list_version": str,
    "quotas": dict,
    "quiz": dict,
    "generation": dict,
    "retries": dict,
    "embeddings": dict,
    "thresholds": dict,
}


class ConfigError(Exception):
    """The configuration cannot be used."""


def config_path(topic: str) -> Path:
    return CONFIG_DIR / f"{topic}.yaml"


def available_topics() -> list[str]:
    return sorted(p.stem for p in CONFIG_DIR.glob("*.yaml"))


def load_config(topic: str) -> dict:
    path = config_path(topic)
    if not path.exists():
        raise ConfigError(f"No configuration for topic {topic!r}. Available: {', '.join(available_topics())}")
    with path.open(encoding="utf-8") as file:
        config = yaml.safe_load(file)
    if not isinstance(config, dict):
        raise ConfigError(f"{path.name} is not a YAML mapping.")
    return config


def file_sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as file:
        for block in iter(lambda: file.read(1 << 16), b""):
            digest.update(block)
    return digest.hexdigest()


def check_quotas(quotas: dict, total: int = 15) -> str | None:
    """Return an error message, or None if the quotas are usable (Exposé FR-04)."""
    bad = [k for k, v in quotas.items() if not isinstance(v, int) or isinstance(v, bool) or v < 0]
    if bad:
        return f"Quotas must be whole numbers >= 0: {', '.join(map(str, bad))}."
    current = sum(quotas.values())
    if current != total:
        diff = total - current
        return (f"Quotas sum to {current}, not {total}: "
                f"{abs(diff)} question(s) {'missing' if diff > 0 else 'too many'}.")
    return None


def provider_preferences(generation: dict) -> dict:
    """The OpenRouter "provider" object: one host, one precision, no fallback."""
    prefs: dict = {"allow_fallbacks": bool(generation.get("allow_fallbacks", False))}
    if generation.get("route_provider"):
        prefs["only"] = [generation["route_provider"]]
    if generation.get("quantization"):
        prefs["quantizations"] = [generation["quantization"]]
    return prefs


def check_response_route(generation: dict, response: dict) -> str | None:
    """Return why a response must be rejected, or None if the configured model and host
    produced it. The generation step (plan step 6) rejects any response with a reason."""
    model = response.get("model")
    if model != generation.get("model"):
        return f"Wrong model: expected {generation.get('model')}, got {model}."
    expected = generation.get("expected_provider")
    if expected and response.get("provider") != expected:
        return f"Wrong provider: expected {expected}, got {response.get('provider')}."
    return None


def check_config(config: dict) -> tuple[list[str], list[str]]:
    """Return (errors, open_points). Errors block generation; open points are values still to
    be fixed before the pilot (null in the file)."""
    errors: list[str] = []
    for key, kind in REQUIRED.items():
        if not isinstance(config.get(key), kind):
            errors.append(f"'{key}' is missing or not a {kind.__name__}.")
    if errors:
        return errors, []

    pdf = QUIZ_LAB_DIR / config["source"].get("pdf", "")
    if not pdf.is_file():
        errors.append(f"Source PDF not found: {pdf.relative_to(QUIZ_LAB_DIR)}")
    elif config["source"].get("sha256") and file_sha256(pdf) != config["source"]["sha256"]:
        errors.append("Source PDF has changed: its SHA-256 does not match source.sha256.")

    prompt = QUIZ_LAB_DIR / config["generation"].get("prompt", "")
    if not prompt.is_file():
        errors.append(f"Prompt file not found: {prompt.relative_to(QUIZ_LAB_DIR)}")

    quota_error = check_quotas(config["quotas"], config["quiz"].get("num_questions", 15))
    if quota_error:
        errors.append(quota_error)

    open_points = [f"{group}.{key}" for group in ("generation", "embeddings", "thresholds")
                   for key, value in config[group].items()
                   if value is None and key != "seed"]
    return errors, open_points
