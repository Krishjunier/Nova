import json

transcript_path = r'C:\Users\Lap1886\.gemini\antigravity\brain\e5ca04f9-cc08-4f11-9b9e-75a9eba30b85\.system_generated\logs\transcript.jsonl'
with open(transcript_path, 'r', encoding='utf-8') as f:
    for line in f:
        obj = json.loads(line)
        if obj.get('type') == 'USER_INPUT':
            content = obj.get('content', '')
            print(f"Step {obj.get('step_index')}: {content}\n---")
