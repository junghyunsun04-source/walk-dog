import glob, pathlib
root = pathlib.Path(__file__).parent
parts = [ (root/'src/head.html').read_text() ]
for f in sorted(glob.glob(str(root/'src/js/*.js'))):
    parts.append('{\n' if False else '')
    parts.append(pathlib.Path(f).read_text())
parts.append((root/'src/tail.html').read_text())
out = root/'index.html'
out.write_text('\n'.join(parts))
print(out, out.stat().st_size, 'bytes')
