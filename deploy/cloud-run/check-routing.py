"""Exercise a local Ollama instance without invoking any mail transport."""
import json
from urllib.request import Request, urlopen

tool = {"type": "function", "function": {
    "name": "forward_email",
    "description": "Select the single forwarding route for the user's message.",
    "parameters": {"type": "object", "additionalProperties": False,
                   "required": ["routeId"], "properties": {
                       "routeId": {"type": "string", "enum": ["billing", "support"]}}}}}
for message, expected in [("Please send my invoice.", "billing"),
                          ("I cannot log in. Please reset my password.", "support")]:
    body = {"model": "qwen3.5:0.8b", "stream": False, "think": "low",
            "options": {"temperature": 0, "num_predict": 512}, "tools": [tool],
            "messages": [{"role": "system", "content": (
                "Call forward_email exactly once with only routeId. "
                "Route invoices to billing and login problems to support.")},
                {"role": "user", "content": message}]}
    req = Request("http://127.0.0.1:11434/api/chat", json.dumps(body).encode(),
                  {"Content-Type": "application/json"})
    with urlopen(req, timeout=240) as response:
        calls = json.load(response)["message"].get("tool_calls", [])
    print(calls)
    if len(calls) != 1 or calls[0]["function"]["name"] != "forward_email" or calls[0]["function"]["arguments"] != {"routeId": expected}:
        raise RuntimeError("Incorrect routing")
