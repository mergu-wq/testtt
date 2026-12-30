import fs from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const sourceRoot = path.resolve(process.argv[2] || 'upstream');
const output = path.join(sourceRoot, 'out', 'CinconViewModel.nobody');
const cmake = path.join(sourceRoot, 'CMakeLists.txt');
const source = path.resolve('ci/native-viewmodel-export.cpp');

for (const required of ['native/body/arms.cpp', 'native/body/shirt.cpp', 'native/body/assembly.cpp']) {
  await fs.access(path.join(sourceRoot, required));
}
await fs.mkdir(path.dirname(output), { recursive: true });

let config = await fs.readFile(cmake, 'utf8');
const marker = '# CINCON_NATIVE_VIEWMODEL_EXPORT';
if (!config.includes(marker)) {
  config += `

${marker}
add_executable(cincon_native_viewmodel_export "${source.replaceAll('\\\\', '/')}")
target_link_libraries(cincon_native_viewmodel_export PRIVATE nobody_body nobody_skin nobody_head)
`;
  await fs.writeFile(cmake, config);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(command + ' exited with status ' + result.status);
}

const buildDir = path.join(sourceRoot, 'build-cincon-viewmodel');
run('cmake', ['-S', sourceRoot, '-B', buildDir, '-DCMAKE_BUILD_TYPE=Release', '-DBUILD_TESTING=OFF']);
run('cmake', ['--build', buildDir, '--target', 'cincon_native_viewmodel_export', '--config', 'Release', '--parallel', '2']);
const executable = path.join(buildDir, process.platform === 'win32' ? 'Release/cincon_native_viewmodel_export.exe' : 'cincon_native_viewmodel_export');
run(executable, [output]);
