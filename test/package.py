"""Run the Store build using just the files declared in mgu-repo.json."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile

root = Path(__file__).resolve().parents[1]
apps = json.loads((root / 'mgu-repo.json').read_text())['apps']
build = apps['build']
folder, = root.glob(apps['path'])
spec = json.loads((folder / apps['manifest']).read_text())
assert spec['version'] == '0.6.1'
assert all(item['reset'] == spec['version'] for item in spec['settings'])
assert apps['requires'] == spec['requires']
assert spec['id'] == folder.name
with tempfile.TemporaryDirectory() as tmp:
    work = Path(tmp)
    for name in [folder.relative_to(root), build['python'], *build['shared']]:
        src = root / name
        if src.is_dir():
            shutil.copytree(src, work / name)
        else:
            (work / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, work / name)
    out = work / 'out'
    out.mkdir()
    subprocess.run([sys.executable, build['python'], *[a.format(**spec) for a in build['args']]],
                   cwd=work, env=dict(os.environ, MGU_OUT=str(out)), check=True)
    with tarfile.open(work / build['output'].format(**spec)) as archive:
        names = archive.getnames()
        assert not any('oap-sdk' in name for name in names)
        def read(name):
            return json.load(archive.extractfile('package/' + name))
        pkg = read('package.json')
        assert pkg['name'] == spec['id'] and pkg['version'] == spec['version']
        assert pkg["mguInternet"] is True
        for module in ('trip', 'trip_render', 'debug', 'settings'):
            assert f'package/javascript/{module}.js' in names
        assert 'package/' + pkg['main'] in names
        assert spec['title'] in str(read('rhmiData/variantGroups/Common/texts/ja_JP.json'))
        runtime = read('javascript/kit/app-spec.json')
        assert runtime['settings'] == spec['settings']
        # Simulate an upgrade with all old switches on, then a normal restart.
        (work / 'settings.json').write_text(json.dumps({
            **{k: True for k in ('display', 'hud', 'trip', 'auto', 'panel', 'right', 'debug')},
            'uploadUrl': 'https://example.org/old',
            **{'_reset_' + k: '0.6.0' for k in ('display', 'hud', 'trip', 'auto', 'panel', 'right', 'debug', 'uploadUrl')}
        }))
        subprocess.run(['node', '-e', '''
            const assert = require('assert');
            const { Settings } = require('./vendor/mgu-kit/runtime/mgu');
            const schema = JSON.parse(process.argv[1]);
            const open = () => new Settings(schema, process.cwd());
            const prefs = open();
            for (const item of schema) assert.strictEqual(prefs.get(item.key), item.default);
            prefs.set('display', true, 'user');
            prefs.set('uploadUrl', 'https://example.org/log', 'user');
            assert.strictEqual(open().get('uploadUrl'), 'https://example.org/log');
            prefs.set('trip', true, 'user');
            assert.strictEqual(open().get('trip'), true);
            prefs.set('right', true, 'user');
            assert.strictEqual(open().get('display'), true);
            assert.strictEqual(open().get('right'), true);
        ''', json.dumps(runtime['settings'])], cwd=work, check=True)
        ui = read('rhmiData/uiDescriptions/ID7/uiDescription.json')
        main = next(c for c in ui['containers'].values() if c['name'] == 'MAIN')
        controls = {c['name']: c['type'] for c in main['components'].values()}
        assert controls['BRAKE_DIAG'] == 'label' and controls['SET_PANEL'] == 'checkBox'
        assert controls['SET_AUTO'] == controls['SET_HUD'] == controls['SET_TRIP'] == 'checkBox'
        assert controls["BTN_SEND"] == controls["BTN_URL"] == controls["BTN_PAIR"] == "button"
        assert "SET_UPLOADURL" not in controls and "RESULT" in controls
        assert controls['SET_RIGHT'] == 'checkBox' and 'SET_LEVELS' not in controls
        proxies = read('manifest.json')['proxies']
        for iface, fields in spec['signals'].items():
            assert proxies[iface] == {'attributes': {f: 's' for f in fields if not f.startswith('_')},
                                      'instances': '1'}
        for name in names:
            if name.endswith('.js'):
                subprocess.run(['node', '--check'], input=archive.extractfile(name).read(), check=True)
print('OK')
