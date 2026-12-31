"""Step 274: records the names Kin say when given work, each kind's own name, and Spirit Bolt's new word (Zhek).

The voices are the game's own computer-made ones (step 214): each is carried on from its own files in public/sound/voice, so a
person sounds the same. No real person's voice. Needs `pip install qwen-tts` (Apache 2.0) and the model below; runs on a
graphics card, or slowly without one.

  python art/sound/record_names.py OUT [only]     several takes of each line as OUT/<file>.<take>.wav (`only`: part of a file's name)
  python art/sound/record_names.py OUT --keep     the clearest take in the truest voice, as mp3, into public/sound/voice
"""
import os, subprocess, sys
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parents[2] / 'public/sound/voice'
MODEL, LISTENER = os.environ.get('TTS_MODEL', 'Qwen/Qwen3-TTS-12Hz-1.7B-Base'), os.environ.get('ASR_MODEL', 'openai/whisper-small.en')
TAKES, AT_ONCE, RATE = 4, 5, 24000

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
    yield 'shaman-pick3', 'shaman', 'Eh-yah-ven.'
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
    todo = {}
    for file, voice, text in lines():
        if only in file and not (out / f'{file}.{TAKES}.wav').exists():
            todo.setdefault(voice, []).append((file, text))
    for voice, says in todo.items():
        wav, words = reference(voice)
        prompt = model.create_voice_clone_prompt(ref_audio=(wav, RATE), ref_text=words)
        for i in range(0, len(says), AT_ONCE):
            part = [(f, t, n) for f, t in says[i:i + AT_ONCE] for n in range(1, TAKES + 1)]
            with torch.inference_mode():
                wavs, rate = model.generate_voice_clone(text=[t for _, t, _ in part], language=['English'] * len(part), voice_clone_prompt=prompt * len(part), max_new_tokens=36)
            for (f, _, n), w in zip(part, wavs):
                sf.write(out / f'{f}.{n}.wav', trimmed(np.asarray(w, np.float32)), rate)
            print('done', *(f for f, _ in says[i:i + AT_ONCE]), flush=True)


def level(x):
    """Loudness of the loud part, so every file is equally loud."""
    r = np.sqrt(np.convolve(x * x, np.ones(1200) / 1200, 'valid'))
    return float(np.percentile(r, 90))


def keep(out):
    """The take whose voice is most like the voice's own, of those a listener (Whisper) hears the words of."""
    import re
    from difflib import SequenceMatcher
    import librosa
    import torch
    from qwen_tts import Qwen3TTSModel
    from transformers import pipeline
    hears = pipeline('automatic-speech-recognition', LISTENER, dtype=torch.bfloat16)
    model = Qwen3TTSModel.from_pretrained(MODEL, device_map='cpu', dtype=torch.float32).model
    # (Sounds a listener spells in many ways count as one.)
    plain = lambda t: re.sub(r'(.)\1+', r'\1', re.sub('[aeiouy]+', 'a', re.sub('h(?![aeiou])|[^a-z]', '', t.lower().replace('ck', 'k').replace('c', 'k').replace('j', 'zh'))))
    like = lambda x: torch.nn.functional.normalize(model.extract_speaker_embedding(audio=x, sr=RATE).flatten(), dim=0)
    want = np.median([level(sound(p)) for p in HERE.glob('kin-*-order*.mp3')])
    own = {}
    for file, voice, text in lines():
        takes = [sound(p) for p in sorted(out.glob(f'{file}.*.wav'))]
        if not takes:
            continue
        if voice not in own:
            own[voice] = like(reference(voice)[0])
        near = [float(like(t) @ own[voice]) for t in takes]
        heard, clear = {}, {}
        for i in sorted(range(len(takes)), key=lambda i: -near[i]):  # the truest voice first, until one is heard clearly
            heard[i] = hears(librosa.resample(takes[i], orig_sr=RATE, target_sr=16000))['text']
            clear[i] = SequenceMatcher(None, plain(text), plain(heard[i])).ratio()
            if clear[i] > 0.9:
                break
        i = max(clear, key=lambda i: clear[i] + near[i])
        print(f'{file}\t{text}\t{heard[i].strip()}\t{clear[i]:.2f}\t{near[i]:.2f}\t{len(takes[i]) / RATE:.2f}', flush=True)
        t = takes[i]
        t = np.clip(t * (want / max(1e-4, level(t))), -0.97, 0.97)
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-q:a', '5', str(HERE / f'{file}.mp3')], input=t.astype(np.float32).tobytes(), check=True)


if __name__ == '__main__':
    out = Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    if '--keep' in sys.argv:
        keep(out)
    else:
        record(out, sys.argv[2] if len(sys.argv) > 2 else '')
