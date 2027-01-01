"""Check the OpenRouter API key and the model gpt-oss-120b.

Usage (from the quiz-lab folder):
    python3 scripts/check_openrouter.py                       # key status and providers of the model
    python3 scripts/check_openrouter.py test                  # plus one short request
    python3 scripts/check_openrouter.py test --long           # plus one long request (~13k input tokens, like approach A)
    python3 scripts/check_openrouter.py test --provider NAME  # send only to this provider, no fallback
    python3 scripts/check_openrouter.py test --provider NAME --quant bf16  # and only at this precision
    python3 scripts/check_openrouter.py test --free           # use the :free variant, if it still exists

Uses only the Python standard library, so it runs before the virtual environment exists.
"""
import json
import socket
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

API = "https://openrouter.ai/api/v1"
MODEL = "openai/gpt-oss-120b"


def read_key() -> str:
    env_file = Path(__file__).resolve().parent.parent / ".env"
    if not env_file.exists():
        sys.exit("No .env file in quiz-lab. Copy .env.example to .env and add your key.")
    for line in env_file.read_text().splitlines():
        name, _, value = line.partition("=")
        if name.strip() == "OPENROUTER_API_KEY" and value.strip() and value.strip() != "your-key-here":
            return value.strip()
    sys.exit("OPENROUTER_API_KEY is missing in .env.")


def call(url: str, key: str, body: dict | None = None, fail: bool = True) -> dict | None:
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=data, headers={
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json",
    })
    try:
        with urllib.request.urlopen(request, timeout=300) as response:
            return json.load(response)
    except urllib.error.HTTPError as err:
        message = f"HTTP {err.code}: {err.read().decode(errors='replace')[:800]}"
    except (TimeoutError, socket.timeout):
        message = "No answer within 300 seconds."
    except urllib.error.URLError as err:
        message = f"Connection failed: {err.reason}"
    if fail:
        sys.exit(message)
    print(f"  ({message})")
    return None


def show_key(key: str) -> None:
    info = call(f"{API}/key", key, fail=False)
    if not info:
        return
    data = info.get("data", info)
    print("Key status:")
    for field in ("label", "usage", "limit", "limit_remaining", "is_free_tier"):
        if field in data:
            print(f"  {field:16} {data[field]}")


def show_providers(key: str) -> None:
    info = call(f"{API}/models/{MODEL}/endpoints", key, fail=False)
    if not info:
        return
    endpoints = info.get("data", {}).get("endpoints", [])
    print(f"\nProviders of {MODEL} ({len(endpoints)}):")
    # Parameters the experiment needs: JSON output, fixed temperature, seed, reasoning effort.
    wanted = {"response_format": "json", "structured_outputs": "schema", "temperature": "temp",
              "seed": "seed", "reasoning": "reason"}
    print(f"  {'provider':16} {'tag':22} {'quant':8} {'$/M in':>7} {'$/M out':>8} {'uptime':>7}  supports")
    for e in endpoints:
        pricing = e.get("pricing", {})
        price_in = float(pricing.get("prompt", 0)) * 1_000_000
        price_out = float(pricing.get("completion", 0)) * 1_000_000
        supported = set(e.get("supported_parameters") or [])
        flags = " ".join(short for name, short in wanted.items() if name in supported)
        uptime = e.get("uptime_last_1d")
        uptime_text = f"{uptime:.0f}%" if isinstance(uptime, (int, float)) else "?"
        print(f"  {str(e.get('provider_name')):16} {str(e.get('tag')):22} {str(e.get('quantization')):8} "
              f"{price_in:7.3f} {price_out:8.3f} {uptime_text:>7}  {flags}")
    print("  Use the tag with --provider to pin one provider.")


def filler_text(approx_tokens: int) -> str:
    # About 1.3 tokens per word; numbered sentences so the text is not one repeated line.
    sentences = []
    words = 0
    n = 1
    while words * 1.3 < approx_tokens:
        sentence = (f"Sentence {n}: software testing checks whether a program behaves as "
                    f"specified, and test case {n} covers one specific behaviour of the system.")
        sentences.append(sentence)
        words += len(sentence.split())
        n += 1
    return " ".join(sentences)


def test_request(key: str, long: bool, provider: str | None, free: bool,
                 quant: str | None = None) -> None:
    model = f"{MODEL}:free" if free else MODEL
    if long:
        prompt = (filler_text(13_000) +
                  '\n\nHow many numbered sentences does the text above contain, roughly? '
                  'Return JSON only: {"approx_sentences": <number>}')
    else:
        prompt = 'Return JSON only: {"ok": true}'
    body = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.7,
        # Without a limit OpenRouter reserves credit for the model maximum (65536 tokens).
        "max_tokens": 8000,
        "response_format": {"type": "json_object"},
    }
    if provider:
        body["provider"] = {"only": [provider], "allow_fallbacks": False}
    if quant:
        body.setdefault("provider", {"allow_fallbacks": False})["quantizations"] = [quant]

    print(f"\nTest request: model {model}, {'long' if long else 'short'} prompt"
          f"{f', provider {provider} only' if provider else ''}"
          f"{f', precision {quant} only' if quant else ''} ...")
    started = time.monotonic()
    result = call(f"{API}/chat/completions", key, body)
    seconds = time.monotonic() - started

    usage = result.get("usage", {})
    print(f"  Answered by model:    {result.get('model')}")
    # Which provider actually ran the model: save this with every run.
    print(f"  Answered by provider: {result.get('provider')}")
    print(f"  Answer:               {result['choices'][0]['message'].get('content')}")
    print(f"  Tokens in / out:      {usage.get('prompt_tokens')} / {usage.get('completion_tokens')}")
    if "cost" in usage:
        print(f"  Cost (USD):           {usage['cost']}")
    print(f"  Time:                 {seconds:.1f} s")


def main() -> None:
    args = sys.argv[1:]
    key = read_key()
    show_key(key)
    show_providers(key)
    if "test" in args:
        provider = args[args.index("--provider") + 1] if "--provider" in args else None
        quant = args[args.index("--quant") + 1] if "--quant" in args else None
        test_request(key, "--long" in args, provider, "--free" in args, quant)
    else:
        print("\nRun again with 'test' to send a request.")


if __name__ == "__main__":
    main()
