"""Misst den Grafikspeicher während einer Antwort. Ohne NVIDIA-Karte (z.B. am Mac) bleiben die Werte leer."""

import threading

import requests

from app.llm import ollama_url

try:
    import pynvml
    pynvml.nvmlInit()
    _gpu = pynvml.nvmlDeviceGetHandleByIndex(0)
except Exception:  # Bibliothek, Treiber oder Karte fehlt
    _gpu = None


def gpu_info() -> dict | None:
    if _gpu is None:
        return None
    name, driver = pynvml.nvmlDeviceGetName(_gpu), pynvml.nvmlSystemGetDriverVersion()
    return {
        "name": name.decode() if isinstance(name, bytes) else name,
        "driver": driver.decode() if isinstance(driver, bytes) else driver,
        "memory_total_mb": pynvml.nvmlDeviceGetMemoryInfo(_gpu).total // 2**20,
        "memory_used_before_mb": _used_mb(),
    }


def _used_mb() -> int:
    return pynvml.nvmlDeviceGetMemoryInfo(_gpu).used // 2**20


class PeakMemory:
    """
    with PeakMemory() as peak: ...    danach steht der höchste Wert in peak.mb

    Ein zweiter Thread fragt den Speicher alle 50 ms ab, während die Antwort entsteht.
    Gemessen wird die ganze Karte, also auch Desktop und andere Programme.
    """

    def __enter__(self):
        self.mb = None
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._watch, daemon=True)
        if _gpu is not None:
            self._thread.start()
        return self

    def _watch(self):
        while True:
            self.mb = max(self.mb or 0, _used_mb())
            if self._stop.wait(0.05):
                return

    def __exit__(self, *_):
        self._stop.set()
        if self._thread.is_alive():
            self._thread.join()


def loaded_model_info(model: str) -> dict:
    """Fragt Ollama, wie viel des Modells im Grafikspeicher liegt. Weniger als alles = CPU-Offloading."""
    name = model if ":" in model else f"{model}:latest"
    response = requests.get(f"{ollama_url()}/api/ps", timeout=5)
    response.raise_for_status()
    loaded = next((m for m in response.json().get("models", []) if m["name"] == name), None)
    if loaded is None:
        return {"model_size_mb": None, "model_vram_mb": None, "cpu_offload": None}
    return {
        "model_size_mb": loaded["size"] // 2**20,
        "model_vram_mb": loaded["size_vram"] // 2**20,
        "cpu_offload": loaded["size_vram"] < loaded["size"],
    }


def unload_models():
    """Entlädt alle Modelle, damit jede Konfiguration mit leerem Grafikspeicher beginnt."""
    response = requests.get(f"{ollama_url()}/api/ps", timeout=5)
    response.raise_for_status()
    for model in response.json().get("models", []):
        # Ohne Prompt und mit keep_alive=0 heißt: nichts erzeugen, nur entladen.
        requests.post(f"{ollama_url()}/api/generate", json={"model": model["name"], "keep_alive": 0},
                      timeout=60).raise_for_status()
