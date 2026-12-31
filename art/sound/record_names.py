"""Step 273: records the names Kin say when given work, each kind's own name, and Spirit Bolt's new word (Zhek).

The voices are the game's own computer-made ones (step 214): each is carried on from its own files in public/sound/voice, so a
person sounds the same. No real person's voice. Needs `pip install qwen-tts` (Apache 2.0) and the model below; runs on a
graphics card, or slowly without one.

  python art/sound/record_names.py OUT [only]     several takes of each line as OUT/<file>.<take>.wav (`only`: part of a file's name)
  python art/sound/record_names.py OUT --keep     the take nearest its voice and usual length, as mp3, into public/sound/voice
"""
import subprocess, sys
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parents[2] / 'public/sound/voice'
MODEL, TAKES, RATE = 'Qwen/Qwen3-TTS-12Hz-1.7B-Base', 4, 24000

# file key (src/ui/voices.ts) -> the name as it is said (the names: https://claude.ai/artifact/1FsH2ATnFFjGLbXBa51gWP)
BUILD = {'hut': 'Meeroo-tahla', 'store': 'Sahma-tahla', 'shieldlodge': 'Gor-tahla', 'emberlodge': 'Kesh-tahla', 'singerlodge': 'Ohna-tahla',
         'shadelodge': 'Nook-tahla', 'circle': 'Ehya-tahla', 'dock': 'Loon-tahla', 'balloonhut': 'Vye-tahla', 'tower': 'Sen-vye', 'fire': 'Kesh-ohna',
         'canoe': 'Loon-eyelo', 'balloon': 'Vye-ahlo'}
BECOME = {'shield': 'Gorven', 'ember': 'Keshven', 'singer': 'Ohna-ven', 'shade': 'Nookven'}
# What each voice's present files say: what it is carried on from.
SAYS = {
    'kin': {'pick1': 'Sen?', 'pick2': 'Ha, miru?', 'pick3': 'Oyo!', 'order1': 'Aylo!', 'order2': 'Tandu.', 'order3': 'Eh-ya, aylo!', 'attack1': 'Miru, harga!'},
    'shield': {'pick1': 'Gor.', 'pick2': 'Sen, gor?', 'order1': 'Dom aylo.', 'order2': 'Gor-tan!'},
    'ember': {'pick1': 'Kesh?', 'pick2': 'Ha! Sen?', 'order1': 'Kesh-aylo!', 'order2': 'Tandu, tandu!'},
    'singer': {'pick1': 'Ona sen?', 'pick2': 'Le-ona.', 'order1': 'Ona aylo.', 'order2': 'Lena tan.'},
    'shade': {'pick1': 'Ssen?', 'pick2': 'Nuk.', 'order1': 'Nuk-aylo.', 'order2': 'Ssa.'},
    'shaman': {'pick1': 'Sen, miru?', 'pick2': 'Eya.', 'order1': 'Aylo.', 'order2': 'Eya tandu.', 'attack1': 'Harga, miru!'},
    'word': {'spear1': 'Vairak!', 'fever1': 'Hargara!', 'ward1': 'Goruba!', 'quake1': 'Dododom!'},
}


def lines():
    """(file, its voice, the text)"""
    for v in ('m1', 'm2', 'w1', 'w2'):
        k = f'kin-{v}'
        for key, name in BUILD.items():  # "Gortala: it will be done." / "Yes: a Gortala!"
            yield f'{k}-name-{key}1', k, f'{name}, tandu!'
            yield f'{k}-name-{key}2', k, f'Eh-ya, {name}!'
        for key, name in BECOME.items():  # "A Gorven: we go!" / "Ha, a Gorven!"
            yield f'{k}-name-{key}1', k, f'{name}, aylo!'
            yield f'{k}-name-{key}2', k, f'Ha, {name}!'
        yield f'{k}-pick4', k, 'Meeroo-en!'
        for who, name in BECOME.items():
            yield f'{who}-{v}-pick3', f'{who}-{v}', f'{name}.'
    yield 'shaman-pick3', 'shaman', 'Ehya-ven.'
    for n in (1, 2):
        yield f'word-bolt{n}', 'word', 'Zhek!'


def sound(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'], check=True, capture_output=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def reference(voice):
    said = SAYS[voice.split('-')[0]]
    gap = np.zeros(int(RATE * 0.25), np.float32)
    return np.concatenate([x for k in said for x in (sound(HERE / f'{voice}-{k}.mp3'), gap)]), ' '.join(said.values())


def trimmed(x):
    loud = np.flatnonzero(np.abs(x) > 0.02 * np.abs(x).max())
    return x[max(0, loud[0] - RATE // 50):loud[-1] + RATE // 12]


def record(out, only):
    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel
    card = torch.cuda.is_available()
    model = Qwen3TTSModel.from_pretrained(MODEL, device_map='cuda:0' if card else 'cpu', dtype=torch.bfloat16)
    prompts = {}
    for file, voice, text in lines():
        if only not in file or (out / f'{file}.{TAKES}.wav').exists():
            continue
        if voice not in prompts:
            wav, says = reference(voice)
            prompts[voice] = model.create_voice_clone_prompt(ref_audio=(wav, RATE), ref_text=says)
        with torch.inference_mode():
            wavs, rate = model.generate_voice_clone(text=[text] * TAKES, language=['English'] * TAKES, voice_clone_prompt=prompts[voice] * TAKES, max_new_tokens=48)
        for n, w in enumerate(wavs, 1):
            sf.write(out / f'{file}.{n}.wav', trimmed(np.asarray(w, np.float32)), rate)
        print(file, text, [round(len(w) / rate, 2) for w in wavs], flush=True)


def level(x):
    """Loudness of the loud part, so every file is equally loud."""
    r = np.sqrt(np.convolve(x * x, np.ones(1200) / 1200, 'valid'))
    return float(np.percentile(r, 90))


def keep(out):
    want = np.median([level(sound(p)) for p in HERE.glob('kin-*-order*.mp3')])
    for file, voice, text in lines():
        takes = [sound(p) for p in sorted(out.glob(f'{file}.*.wav'))]
        if not takes:
            continue
        usual = float(np.median([len(t) for t in takes]))
        # The take of the most usual length: a slip or a swallowed end is the odd one out.
        order = sorted(range(len(takes)), key=lambda i: abs(len(takes[i]) - usual))
        t = takes[order[1 if file == 'word-bolt2' and len(order) > 1 else 0]]
        t = np.clip(t * (want / max(1e-4, level(t))), -0.97, 0.97)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', '5', str(HERE / f'{file}.mp3')], input=t.astype(np.float32).tobytes(), check=True)


if __name__ == '__main__':
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    if '--keep' in sys.argv:
        keep(out)
    else:
        record(out, sys.argv[2] if len(sys.argv) > 2 else '')
