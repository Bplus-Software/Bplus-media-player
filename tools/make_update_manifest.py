#!/usr/bin/env python3
"""Build the small-update payload for B+ Media Player.

Compares the previous release's install folder with the new build, then writes
two files next to the release:

  update-<ver>.json   what changed, where each piece goes, and every hash
  update-<ver>.bin    the changed bytes only, concatenated

The app downloads the .bin (a few hundred KB to a few MB), checks its SHA-256,
then writes each piece to its place: changed blocks into a copy of the exe,
changed files into a staging folder. It then verifies the finished files against
the hashes in the manifest before swapping anything.

usage: make_update_manifest.py OLD_DIR NEW_DIR VERSION OUT_DIR
"""
import hashlib, json, os, sys

BLOCK = 512 * 1024
EXE = 'Bplus Media Player.exe'

def sha(b):
    return hashlib.sha256(b).hexdigest()

def sha_file(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for c in iter(lambda: f.read(1 << 20), b''):
            h.update(c)
    return h.hexdigest()

def main(old, new, version, outdir):
    os.makedirs(outdir, exist_ok=True)
    new_exe = os.path.join(new, EXE)
    old_exe = os.path.join(old, EXE)
    blob = bytearray()
    blocks = []
    with open(new_exe, 'rb') as fn, open(old_exe, 'rb') as fo:
        i = 0
        while True:
            b = fn.read(BLOCK)
            if not b:
                break
            o = fo.read(BLOCK)
            if b != o:
                blocks.append({'offset': i * BLOCK, 'size': len(b), 'sha256': sha(b), 'src': len(blob)})
                blob += b
            i += 1
    files = []
    for base, dirs, fs in os.walk(new):
        dirs[:] = [d for d in dirs if d != '$PLUGINSDIR']
        for name in fs:
            p = os.path.join(base, name)
            rel = os.path.relpath(p, new).replace('\\', '/')
            if rel == EXE:
                continue
            op = os.path.join(old, rel)
            data = open(p, 'rb').read()
            same = (os.path.exists(op) and os.path.getsize(op) == len(data)
                    and sha_file(op) == sha(data))
            if not same:
                files.append({'path': rel, 'size': len(data), 'sha256': sha(data), 'src': len(blob)})
                blob += data
    binname = 'update-%s.bin' % version
    binpath = os.path.join(outdir, binname)
    open(binpath, 'wb').write(bytes(blob))
    manifest = {
        'version': version,
        'blob': {'name': binname, 'size': len(blob), 'sha256': sha(bytes(blob))},
        'exe': {'name': EXE, 'size': os.path.getsize(new_exe),
                'sha256': sha_file(new_exe), 'blockSize': BLOCK, 'blocks': blocks},
        'files': files,
    }
    mpath = os.path.join(outdir, 'update-%s.json' % version)
    json.dump(manifest, open(mpath, 'w'), indent=1)
    print('exe blocks changed:', len(blocks))
    print('files changed:', [f['path'] for f in files])
    print('payload: %.2f MB' % (len(blob) / 1048576))
    print(mpath, binpath)

if __name__ == '__main__':
    main(*sys.argv[1:5])
