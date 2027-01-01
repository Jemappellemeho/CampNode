"""Check the OpenRouter API key and the model gpt-oss-120b.

Usage (from the quiz-lab folder):
    python3 scripts/check_openrouter.py                       # key status and providers of the model
    python3 scripts/check_openrouter.py test                  # plus one short request
    python3 scripts/check_openrouter.py test --long           # plus one long request (~13k input tokens, like approach A)
    python3 scripts/check_openrouter.py test --provider NAME  # send only to this provider, no fallback
    python3 scripts/check_openrouter.py test --provider NAME --quant bf16  # and only at this precision
    python3 scripts/check_openrouter.py test --free           # use the :free variant, if it still exists

Uses only the Python standard library, so it runs before the virtual environment exists.

What happens, in order (see main() at the bottom):
    1. read_key()        take OPENROUTER_API_KEY from quiz-lab/.env (the key is never printed)
    2. show_key()        ask OpenRouter about the key: money used, limit, remaining
    3. show_providers()  list every host (provider) that runs gpt-oss-120b, with price,
                         precision (quant) and which parameters it supports
    4. test_request()    only with "test": send one real request and show who answered,
                         how many tokens it used, what it cost and how long it took

Background: OpenRouter is a middleman. We send every request to openrouter.ai, and OpenRouter
forwards it to one of many hosts (DeepInfra, Groq, ...) that run the same open model. For the
experiment we pin exactly one host, so all quizzes come from the same setup.
"""
import json
import socket
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

API = "https://openrouter.ai/api/v1"   # base address of the OpenRouter API
MODEL = "openai/gpt-oss-120b"          # model ID at OpenRouter (same as in config/testing.yaml)


def read_key() -> str:
    """Return the API key from quiz-lab/.env, or stop with a clear message.

    .env is ignored by Git, so the key never ends up in a commit."""
    # __file__ is this script; parent = scripts/, parent.parent = quiz-lab/
    env_file = Path(__file__).resolve().parent.parent / ".env"
    if not env_file.exists():
        sys.exit("No .env file in quiz-lab. Copy .env.example to .env and add your key.")
    # .env has lines like NAME=value; find the one called OPENROUTER_API_KEY.
    for line in env_file.read_text().splitlines():
        name, _, value = line.partition("=")
        # "your-key-here" is the placeholder from .env.example: not a real key.
        if name.strip() == "OPENROUTER_API_KEY" and value.strip() and value.strip() != "your-key-here":
            return value.strip()
    sys.exit("OPENROUTER_API_KEY is missing in .env.")


def call(url: str, key: str, body: dict | None = None, fail: bool = True) -> dict | None:
    """Send one HTTP request to OpenRouter and return the JSON answer as a dictionary.

    body=None  -> GET request  (only reading information, e.g. key status)
    body=dict  -> POST request (sending data, e.g. a chat message to the model)
    fail=True  -> on an error, print it and stop the script
    fail=False -> on an error, print it and return None (the script continues)"""
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(url, data=data, headers={
        "Authorization": f"Bearer {key}",          # proves to OpenRouter that the key is ours
        "Content-Type": "application/json",
    })
    try:
        # timeout=300: a long request (13k tokens plus reasoning) can take a while.
        with urllib.request.urlopen(request, timeout=300) as response:
            return json.load(response)
    except urllib.error.HTTPError as err:
        # OpenRouter answered with an error code, e.g. 401 wrong key, 402 not enough
        # credit, 404 no host matches the filters. The body explains why.
        message = f"HTTP {err.code}: {err.read().decode(errors='replace')[:800]}"
    except (TimeoutError, socket.timeout):
        message = "No answer within 300 seconds."
    except urllib.error.URLError as err:
        # No connection at all (no internet, DNS problem, ...).
        message = f"Connection failed: {err.reason}"
    if fail:
        sys.exit(message)
    print(f"  ({message})")
    return None


def show_key(key: str) -> None:
    """Print what OpenRouter knows about the key. The key itself is shown only shortened
    (label sk-or-v1-2b4...122), so this output is safe to share."""
    info = call(f"{API}/key", key, fail=False)
    if not info:
        return
    data = info.get("data", info)
    print("Key status:")
    # usage = dollars spent so far, limit = credit limit set on the key,
    # limit_remaining = what is left, is_free_tier = no credits bought yet.
    for field in ("label", "usage", "limit", "limit_remaining", "is_free_tier"):
        if field in data:
            print(f"  {field:16} {data[field]}")


def show_providers(key: str) -> None:
    """Print one line per host that runs the model: price, precision, uptime, features."""
    info = call(f"{API}/models/{MODEL}/endpoints", key, fail=False)
    if not info:
        return
    endpoints = info.get("data", {}).get("endpoints", [])
    print(f"\nProviders of {MODEL} ({len(endpoints)}):")
    # Parameters the experiment needs: JSON output, fixed temperature, seed, reasoning effort.
    # Left: name used by OpenRouter; right: short label printed in the "supports" column.
    wanted = {"response_format": "json", "structured_outputs": "schema", "temperature": "temp",
              "seed": "seed", "reasoning": "reason"}
    print(f"  {'provider':16} {'tag':22} {'quant':8} {'$/M in':>7} {'$/M out':>8} {'uptime':>7}  supports")
    for e in endpoints:
        # Prices come per token; multiplied by 1,000,000 they read as "dollars per million tokens".
        pricing = e.get("pricing", {})
        price_in = float(pricing.get("prompt", 0)) * 1_000_000       # text we send
        price_out = float(pricing.get("completion", 0)) * 1_000_000  # text the model writes
        supported = set(e.get("supported_parameters") or [])
        flags = " ".join(short for name, short in wanted.items() if name in supported)
        uptime = e.get("uptime_last_1d")                             # % of the last day it worked
        uptime_text = f"{uptime:.0f}%" if isinstance(uptime, (int, float)) else "?"
        # tag = exact host ID to pin (e.g. deepinfra/bf16); quant = number precision of the
        # weights (bf16 = full model precision, fp4 = compressed, unknown = not disclosed).
        print(f"  {str(e.get('provider_name')):16} {str(e.get('tag')):22} {str(e.get('quantization')):8} "
              f"{price_in:7.3f} {price_out:8.3f} {uptime_text:>7}  {flags}")
    print("  Use the tag with --provider to pin one provider.")


def filler_text(approx_tokens: int) -> str:
    """Made-up text of roughly `approx_tokens` tokens, to test a request as long as approach A
    (the whole chapter in one prompt). It is not the book, so nothing copyrighted is sent."""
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
    """Send one chat request to the model and print who answered and what it cost."""
    # ":free" was a free variant of the model at OpenRouter; it may no longer exist.
    model = f"{MODEL}:free" if free else MODEL
    # Short test: a tiny prompt. Long test: ~13k tokens plus a question, like approach A.
    if long:
        prompt = (filler_text(13_000) +
                  '\n\nHow many numbered sentences does the text above contain, roughly? '
                  'Return JSON only: {"approx_sentences": <number>}')
    else:
        prompt = 'Return JSON only: {"ok": true}'

    # The request in the OpenAI chat format, which OpenRouter understands.
    body = {
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.7,                          # same value as in the config
        # Without a limit OpenRouter reserves credit for the model maximum (65536 tokens).
        "max_tokens": 8000,
        "response_format": {"type": "json_object"},  # ask for a JSON answer
    }
    # "provider" tells OpenRouter which hosts it may use:
    #   only            -> just this host
    #   allow_fallbacks -> False: if that host fails, return an error, never try another host
    #   quantizations   -> only hosts running the model at this precision (e.g. bf16)
    if provider:
        body["provider"] = {"only": [provider], "allow_fallbacks": False}
    if quant:
        body.setdefault("provider", {"allow_fallbacks": False})["quantizations"] = [quant]

    print(f"\nTest request: model {model}, {'long' if long else 'short'} prompt"
          f"{f', provider {provider} only' if provider else ''}"
          f"{f', precision {quant} only' if quant else ''} ...")
    started = time.monotonic()                       # stopwatch start
    result = call(f"{API}/chat/completions", key, body)
    seconds = time.monotonic() - started

    usage = result.get("usage", {})
    # The answer says which model and which host actually produced it. The generation code
    # (step 6) checks these two fields on every answer and rejects anything unexpected.
    print(f"  Answered by model:    {result.get('model')}")
    # Which provider actually ran the model: save this with every run.
    print(f"  Answered by provider: {result.get('provider')}")
    print(f"  Answer:               {result['choices'][0]['message'].get('content')}")
    # prompt_tokens = what we sent, completion_tokens = what the model wrote (incl. reasoning).
    print(f"  Tokens in / out:      {usage.get('prompt_tokens')} / {usage.get('completion_tokens')}")
    if "cost" in usage:
        print(f"  Cost (USD):           {usage['cost']}")
    print(f"  Time:                 {seconds:.1f} s")


def main() -> None:
    # sys.argv holds the words typed after the script name, e.g. ["test", "--provider", "groq"].
    args = sys.argv[1:]
    key = read_key()
    show_key(key)
    show_providers(key)
    if "test" in args:
        # The value after "--provider" / "--quant" is the host tag / precision to require.
        provider = args[args.index("--provider") + 1] if "--provider" in args else None
        quant = args[args.index("--quant") + 1] if "--quant" in args else None
        test_request(key, "--long" in args, provider, "--free" in args, quant)
    else:
        print("\nRun again with 'test' to send a request.")


# Runs only when the file is started directly (python scripts/check_openrouter.py).
if __name__ == "__main__":
    main()
