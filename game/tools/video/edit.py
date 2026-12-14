#!/usr/bin/env python3
"""
Cuts the Updraft demo video from the takes record.mjs saved. Python standard library + ffmpeg.

    python3 tools/video/edit.py                       # silent-narration cut: game audio + subtitles
    python3 tools/video/edit.py --voice my-voice.wav  # final cut with your narration mixed in

Writes to tools/video/out/:
    updraft-demo-subs.mp4     game audio + burned-in subtitles: watch this while you record your voice
    updraft-demo-clean.mp4    game audio, no subtitles (for editing elsewhere)
    updraft-demo.srt          the subtitles, to upload to YouTube as captions
    narration-cues.md         every line with its timecode, to read from
    updraft-demo-final.mp4    (with --voice) your voice + ducked game audio + burned subtitles, ready to upload

The video opens with a ~5 s trailer cold open: fast cuts from a real run (reveals in both games, a round
card, streak bursts, the sky climbing to orbit) with title slams, then the Updraft logo.
"""
import argparse
import bisect
import json
import shutil
import struct
import subprocess
import sys
import wave
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
OUT = HERE / 'out'
TAKES = OUT / 'takes'
CLIPS = OUT / 'clips'
FONTS = OUT / 'fonts'
FPS = 30
W, H = 1920, 1080
SR = 48000

# Takes in the order they play after the cold open.
SEQUENCE = ['intro', 'run', 'phone', 'data', 'dealer', 'built', 'outro']


def ff(*args, quiet=True):
    cmd = ['ffmpeg', '-hide_banner', '-y', *(['-loglevel', 'error'] if quiet else []), *map(str, args)]
    subprocess.run(cmd, check=True)


def load(name):
    return json.loads((TAKES / name / 'take.json').read_text())


def lines():
    """The narration text, read from script.mjs so there is one source of truth."""
    src = (HERE / 'script.mjs').read_text()
    body = src[src.index('export const LINES = {') + len('export const LINES = {'):src.index('};', src.index('export const LINES'))]
    out = {}
    for raw in body.splitlines():
        raw = raw.strip()
        if not raw or raw.startswith('//') or ':' not in raw:
            continue
        key, val = raw.split(':', 1)
        val = val.strip().rstrip(',').strip()
        out[key.strip()] = val[1:-1].replace("\\'", "'")
    return out


# ---------- audio sync ----------

def onsets(path, thresh=0.02, gap=0.15):
    """Start times (s) of sounds in a wav: runs of 10 ms windows louder than thresh, split by gap seconds of quiet."""
    with wave.open(str(path)) as w:
        n, ch, sw, sr = w.getnframes(), w.getnchannels(), w.getsampwidth(), w.getframerate()
        data = w.readframes(n)
    assert sw == 2
    samples = struct.unpack(f'<{len(data) // 2}h', data)
    win = sr // 100
    starts, last_loud = [], -1e9
    for i in range(0, len(samples) // ch - win, win):
        chunk = samples[i * ch:(i + win) * ch:ch]
        peak = max(abs(s) for s in chunk) / 32768
        t = i / sr
        if peak > thresh:
            if t - last_loud > gap:
                starts.append(t)
            last_loud = t
    return starts, n / sr


def audio_offset(take):
    """Audio time minus take time, measured with the sync beeps at both ends."""
    wav = TAKES / take['name'] / 'audio.wav'
    if not wav.exists():
        return None
    starts, _ = onsets(wav)
    if not starts:
        return None
    first = starts[0] - take['syncStart']
    ends = [t for t in starts if abs(t - take['syncEnd'] - first) < 0.25]
    if not ends:
        print(f"  note: {take['name']}: end beep missing, syncing on the start beep only")
        return first
    return (first + ends[-1] - take['syncEnd']) / 2


# ---------- takes to clips ----------

def render_take(name):
    """frames + audio -> a 30 fps clip of the take's content, with the take's own clock (content starts at 0)."""
    take = load(name)
    CLIPS.mkdir(parents=True, exist_ok=True)
    dst = CLIPS / f'{name}.mkv'
    src_dir = TAKES / name
    if dst.exists() and dst.stat().st_mtime > (src_dir / 'take.json').stat().st_mtime:
        return take
    frames = take['frames']
    lst = src_dir / 'frames.txt'
    with lst.open('w') as f:
        for i, t in enumerate(frames):
            end = frames[i + 1] if i + 1 < len(frames) else take['duration']
            start = 0 if i == 0 else t
            f.write(f"file 'f/{i:05d}.jpg'\nduration {max(end - start, 0.001):.4f}\n")
        f.write(f"file 'f/{len(frames) - 1:05d}.jpg'\n")
    c0 = take['contentStart']
    dur = take['contentEnd'] - c0
    off = audio_offset(take)
    print(f'  {name}: {dur:.1f}s, audio offset {off if off is None else round(off * 1000)} ms')
    args = ['-f', 'concat', '-safe', '0', '-i', lst]
    if off is not None:
        args += ['-i', src_dir / 'audio.wav']
        a = f"[1:a]atrim=start={max(c0 + off, 0):.4f}:duration={dur:.4f},asetpts=PTS-STARTPTS,aresample={SR}," \
            f"apad=whole_dur={dur:.4f}[a]"
    else:
        args += ['-f', 'lavfi', '-t', f'{dur:.4f}', '-i', f'anullsrc=r={SR}:cl=stereo']
        a = '[1:a]anull[a]'
    v = f"[0:v]fps={FPS},trim=start={c0:.4f}:duration={dur:.4f},setpts=PTS-STARTPTS,scale={W}:{H},format=yuv420p[v]"
    ff(*args, '-filter_complex', f'{v};{a}', '-map', '[v]', '-map', '[a]',
       '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-c:a', 'pcm_s16le', '-ar', SR, dst)
    return take


def at(take, t):
    """Take time -> clip time."""
    return t - take['contentStart']


def ev(take, kind, **match):
    return [e for e in take['events'] if e['ev'] == kind and all(e.get(k) == v for k, v in match.items())]


# ---------- the cold open ----------

def esc(text):
    return text.replace('\\', '\\\\').replace(':', '\\:').replace("'", "’")


def slam(text, at, size=190):
    """Title slam from `at` seconds into the shot: the action blurs and darkens, big white type pops in."""
    font = FONTS / 'Unbounded-800.ttf'
    on = f"enable='gte(t,{at})'"
    return (f"gblur=sigma=22:{on},eq=brightness=-0.16:saturation=1.2:{on},"
            f"drawtext=fontfile='{font}':text='{esc(text)}':fontsize={size}:fontcolor=white:"
            f"x=(w-text_w)/2:y=(h-text_h)/2:shadowcolor=0x0b1b2e@0.6:shadowx=0:shadowy=14:"
            f"alpha='min(1,(t-{at})/0.06)':{on}")


def cold_open():
    """~5.5 s of fast cuts from real runs. Returns (clip, start, dur, slam text, slam at, slam size)."""
    broll, lol = load('broll'), load('lolroll')
    b_ans, l_ans = ev(broll, 'answer'), ev(lol, 'answer')
    # The round card is on screen for ~2.8 s before the round's first question (the 'round' event).
    rounds = ev(broll, 'round')
    ms = {e['score']: e['t'] for e in ev(broll, 'milestone')}
    return [
        ('broll', at(broll, b_ans[1]['t']) + 0.1, 1.0, 'HIGHER', 0.55, 200),       # a VALORANT reveal
        ('lolroll', at(lol, l_ans[2]['t']) + 0.1, 1.0, 'OR LOWER?', 0.55, 200),    # a League reveal
        ('broll', at(broll, rounds[1]['t']) - 2.3, 0.65, None, 0, 0),              # a round card
        ('broll', at(broll, ms[10]) - 0.05, 0.6, None, 0, 0),                      # 10 in a row, golden
        ('broll', at(broll, ms[15]) - 0.05, 0.6, None, 0, 0),                      # 15, dusk
        ('broll', at(broll, ms[20]) - 0.05, 1.55, 'HOW HIGH CAN YOU GO?', 0.7, 96),  # 20, into orbit
    ]


def keep_ranges(take, gap_keep_head=2.0, gap_keep_tail=2.5, min_cut=2.0):
    """Clip-time ranges to keep: long stretches with no narration are shortened, never through a milestone
    burst or a round card."""
    end = take['contentEnd'] - take['contentStart']
    if take['name'] != 'run':
        return [(0.0, end)]
    cues = sorted((at(take, c['start']), at(take, c['end'])) for c in take['cues'])
    protect = [(at(take, e['t']) - 0.5, at(take, e['t']) + 2.5) for e in ev(take, 'milestone')]
    protect += [(at(take, e['t']) - 3.1, at(take, e['t']) + 0.3) for e in ev(take, 'round')]
    cuts = []
    for (_, e1), (s2, _) in zip(cues, cues[1:]):
        lo, hi = e1 + gap_keep_head, s2 - gap_keep_tail
        pieces = [(lo, hi)]
        for p0, p1 in protect:
            pieces = [q for a, b in pieces for q in ((a, min(b, p0)), (max(a, p1), b)) if q[1] - q[0] > 0]
        best = max(pieces, key=lambda q: q[1] - q[0], default=None)
        if best and best[1] - best[0] >= min_cut:
            cuts.append(best)
    ranges, t = [], 0.0
    for a, b in cuts:
        ranges.append((t, a))
        t = b
    ranges.append((t, end))
    if cuts:
        print(f"  {take['name']}: trimmed " + ', '.join(f'{a:.1f}-{b:.1f}s' for a, b in cuts))
    return ranges


# ---------- subtitles ----------

def ts_srt(t):
    ms = round(t * 1000)
    return f'{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}'


def ts_ass(t):
    cs = round(t * 100)
    return f'{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}'


def wrap(text, width=48):
    """Two balanced lines for long cues."""
    if len(text) <= width:
        return [text]
    words, best = text.split(), None
    for i in range(1, len(words)):
        a, b = ' '.join(words[:i]), ' '.join(words[i:])
        score = max(len(a), len(b))
        if best is None or score < best[0]:
            best = (score, a, b)
    return [best[1], best[2]]


def write_subs(cues, text):
    srt, ass = [], []
    for i, c in enumerate(cues, 1):
        t = text[c['id']]
        end = c['end'] - 0.25  # off screen during the breath
        srt.append(f"{i}\n{ts_srt(c['start'])} --> {ts_srt(end)}\n" + '\n'.join(wrap(t)) + '\n')
        ass.append(f"Dialogue: 0,{ts_ass(c['start'])},{ts_ass(end)},Sub,,0,0,0,,{{\\fad(120,120)}}" + '\\N'.join(wrap(t)))
    (OUT / 'updraft-demo.srt').write_text('\n'.join(srt))
    head = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {W}
PlayResY: {H}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,Updraft Sub,46,&H00FFFFFF,&H00FFFFFF,&H402E1B0B,&H402E1B0B,0,0,0,0,100,100,0.3,0,3,14,0,2,200,200,46,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    (OUT / 'updraft-demo.ass').write_text(head + '\n'.join(ass) + '\n')


def sub_font():
    """Outfit 700 under a family name libass can't confuse with anything installed."""
    dst = FONTS / 'UpdraftSub.ttf'
    if dst.exists():
        return
    # fontTools isn't in the stdlib, so rename with a tiny run of `uv` if it is there, else fall back to the file as is.
    script = ("from fontTools.ttLib import TTFont; f=TTFont('%s'); n=f['name']\n"
              "for r in n.names:\n"
              "  if r.nameID in (1,4,16): r.string='Updraft Sub'\n"
              "  if r.nameID in (2,17): r.string='Regular'\n"
              "  if r.nameID==6: r.string='UpdraftSub-Regular'\n"
              "f['OS/2'].usWeightClass=400; f.save('%s')") % (FONTS / 'Outfit-700.ttf', dst)
    if shutil.which('uv'):
        subprocess.run(['uv', 'run', '--quiet', '--with', 'fonttools', 'python', '-c', script], check=True)
    else:
        shutil.copy(FONTS / 'Outfit-700.ttf', dst)


# ---------- assembly ----------

def build(voice=None):
    text = lines()
    print('rendering takes')
    takes = {n: render_take(n) for n in ['broll', 'lolroll', *SEQUENCE]}

    # Segments: (clip name, in, duration, slam text, slam at, slam size, is_cold_open)
    segs = [(c, st, d, tx, sa, sz, True) for c, st, d, tx, sa, sz in cold_open()]
    cues, t = [], sum(sg[2] for sg in segs)
    for n in SEQUENCE:
        tk = takes[n]
        ranges = keep_ranges(tk)
        starts = []
        for a, b in ranges:
            starts.append(t)
            segs.append((n, a, b - a, None, 0, 0, False))
            t += b - a

        def place(ct, ranges=ranges, starts=starts):
            for (a, b), s0 in zip(ranges, starts):
                if ct <= b + 1e-6:
                    return s0 + max(ct, a) - a
            return starts[-1] + ct - ranges[-1][0]
        for c in tk['cues']:
            cues.append({'id': c['id'], 'start': place(at(tk, c['start'])), 'end': place(at(tk, c['end']))})
    total = t
    print(f'total {total:.1f}s ({int(total // 60)}:{total % 60:04.1f}), {len(cues)} lines')
    if total > 180:
        print('  WARNING: over 3:00. Shorten lines in script.mjs and re-record.')

    sub_font()
    write_subs(cues, text)
    with (OUT / 'narration-cues.md').open('w') as f:
        f.write(f'# Updraft demo: narration cues ({int(total // 60)}:{total % 60:04.1f})\n\n'
                'Read each line when its subtitle appears in `updraft-demo-subs.mp4`.\n\n| Time | Line |\n|---|---|\n')
        for c in cues:
            m, sec = divmod(c['start'], 60)
            f.write(f"| {int(m)}:{sec:05.2f} | {text[c['id']]} |\n")

    # One filter graph: trim each segment, style the cold open, concat.
    inputs, parts = [], []
    idx = {}
    for clip, *_ in segs:
        if clip not in idx:
            idx[clip] = len(idx)
            inputs += ['-i', CLIPS / f'{clip}.mkv']
    fc = []
    for k, (clip, s, d, slamtext, slam_at, slam_size, cold) in enumerate(segs):
        i = idx[clip]
        v = f"[{i}:v]trim=start={s:.4f}:duration={d:.4f},setpts=PTS-STARTPTS"
        a = f"[{i}:a]atrim=start={s:.4f}:duration={d:.4f},asetpts=PTS-STARTPTS"
        if cold:
            # Punch-in, a white flash on the cut, darken under the slam.
            z = 1.07 if k % 2 else 1.03
            v += f",scale={int(W * z)}:{int(H * z)},crop={W}:{H},fade=t=in:st=0:d=0.12:color=white"
            if slamtext:
                v += ',' + slam(slamtext, slam_at, slam_size)
            a += ",afade=t=in:d=0.01,afade=t=out:st=%.3f:d=0.03,volume=1.6" % (d - 0.03)
        else:
            # White flash into the logo; a short dip on trims inside the run.
            v += ",fade=t=in:st=0:d=0.18:color=white" if clip == 'intro' and s == 0 else ''
            v += ",fade=t=in:st=0:d=0.12:color=white" if s > 0 else ''
            a += ",afade=t=in:d=0.02"
        fc.append(f"{v},setsar=1[v{k}]")
        fc.append(f"{a}[a{k}]")
    fc.append(''.join(f'[v{k}][a{k}]' for k in range(len(segs))) + f'concat=n={len(segs)}:v=1:a=1[cv][ca]')
    fc.append(f"[cv]fade=t=out:st={total - 0.6:.3f}:d=0.6[vout]")
    # Game sound is quiet by design; lift it, limit peaks, fade the tail.
    fc.append(f"[ca]volume=9dB,alimiter=limit=0.7,afade=t=out:st={total - 0.8:.3f}:d=0.8[game]")

    enc = ['-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', FPS,
           '-c:a', 'aac', '-b:a', '192k', '-ar', SR, '-movflags', '+faststart']
    clean = OUT / 'updraft-demo-clean.mp4'
    print('encoding', clean.name)
    ff(*inputs, '-filter_complex', ';'.join(fc), '-map', '[vout]', '-map', '[game]', *enc, clean)

    subs = f"ass='{OUT / 'updraft-demo.ass'}':fontsdir='{FONTS}'"
    print('encoding updraft-demo-subs.mp4')
    ff('-i', clean, '-vf', subs, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p',
       '-c:a', 'copy', '-movflags', '+faststart', OUT / 'updraft-demo-subs.mp4')

    if voice:
        print('encoding updraft-demo-final.mp4 with', voice)
        # Voice: cleaned and levelled. Game: ducked whenever you speak. Whole mix: -14 LUFS for YouTube.
        mix = ("[1:a]highpass=f=80,afftdn=nf=-25,acompressor=threshold=-20dB:ratio=3:attack=5:release=120,"
               "loudnorm=I=-16:TP=-2:LRA=9,aresample=48000,asplit=2[vo][sc];"
               "[0:a]volume=-3dB[g];[g][sc]sidechaincompress=threshold=0.03:ratio=8:attack=20:release=400[gd];"
               "[gd][vo]amix=inputs=2:duration=first:normalize=0,loudnorm=I=-14:TP=-1.5:LRA=11[out]")
        ff('-i', clean, '-i', voice, '-filter_complex', f"[0:v]{subs}[v];{mix}", '-map', '[v]', '-map', '[out]',
           '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p',
           '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', OUT / 'updraft-demo-final.mp4')
    print('done:', *(p.name for p in sorted(OUT.glob('updraft-demo*'))))


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--voice', type=Path, help='your recorded narration (wav/mp3/m4a), timed to updraft-demo-subs.mp4')
    a = ap.parse_args()
    build(a.voice)
