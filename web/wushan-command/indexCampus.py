"""Create a read-only byte-range table for the original shared campus.
Only a verified, local R3 distribution is accepted. This does not extract it.
"""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED, ZIP_STORED
import gzip, hashlib, json, struct, sys
archive, dest = map(Path, sys.argv[1:])
with archive.open('rb') as src:
    digest = hashlib.sha256()
    for chunk in iter(lambda: src.read(1024*1024), b''):
        digest.update(chunk)
    stamp = digest.hexdigest()
if stamp != '13c371c977d566b0e69b7cfb783387a0c2af002bcf116584ce9ab1bd1fb41da8':
    raise ValueError('Expected the original R3 release')
entries = {}
with archive.open('rb') as raw, ZipFile(archive) as z:
    for ent in z.infolist():
        name = ent.filename
        if name in ('site/physics.bin','site/radar.webp'):
            key = name[5:]
        elif name.startswith('engine/dist/worlds/campus/'):
            key = name[26:]
            if not key.startswith(('campus/', 'models/', 'maps/')):
                continue
        else:
            continue
        if ent.is_dir():
            continue
        assert key not in entries and ent.compress_type in (ZIP_STORED, ZIP_DEFLATED)
        assert ent.file_size < 32*1024*1024 and '..' not in key.split('/')
        raw.seek(ent.header_offset)
        header = raw.read(30)
        assert header[:4] == b'PK\x03\x04'
        length, extra = struct.unpack_from('<HH', header, 26)
        entries[key] = [raw.tell()+length+extra,ent.compress_size,ent.file_size,ent.compress_type]
assert len(entries)==4476, len(entries)
data = dict(entries=entries, sha256=stamp, size=archive.stat().st_size)
with dest.open('xb') as f:
    f.write(gzip.compress(json.dumps(data,separators=(',',':')).encode(), compresslevel=9,mtime=0))
print(len(entries), 'shared assets;',dest.stat().st_size,'bytes in local index')