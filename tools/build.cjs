// 只打包扩展运行文件和说明，测试、构建工具和源码图标留在仓库。
const fs = require('node:fs/promises');
const path = require('node:path');
const JSZip = require('jszip');
const {minify} = require('terser');

async function build() {
  const root = path.join(__dirname, '..');
  const out = path.resolve(process.argv[2] || path.join(root, 'dist'));
  const manifest = JSON.parse(await fs.readFile(path.join(root, 'manifest.json'), 'utf8'));
  const files = new Set([
    'manifest.json', '使用说明.txt', ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap(script => [...(script.js || []), ...(script.css || [])])
  ]);
  const zip = new JSZip();
  let total = 0;
  for (const file of files) {
    let data = await fs.readFile(path.join(root, file));
    if (file.endsWith('.js')) {
      // 保留独立内容脚本之间共享的顶层名称。
      const result = await minify(data.toString(), {ecma: 2022, toplevel: false});
      data = Buffer.from(result.code);
    } else if (file.endsWith('.css')) {
      data = Buffer.from(data.toString().replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim());
    } else if (file === 'manifest.json') {
      data = Buffer.from(JSON.stringify(manifest));
    }
    total += data.length;
    zip.file(file, data, {
      date: new Date(Date.UTC(1980, 0, 1)), createFolders: false,
      compression: file.endsWith('.png') ? 'STORE' : 'DEFLATE'
    });
  }
  const bytes = await zip.generateAsync({type: 'nodebuffer', compressionOptions: {level: 9}});
  await fs.mkdir(out, {recursive: true});
  const target = path.join(out, 'douyin-quick-block-v' + manifest.version + '.zip');
  await fs.writeFile(target, bytes);
  console.log(target, 'ZIP', bytes.length, 'bytes, unpacked', total, 'bytes');
}

build().catch(error => { console.error(error); process.exitCode = 1; });
