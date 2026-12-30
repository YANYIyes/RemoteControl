'use strict';
// [v2.2] 共享文件路径沙箱: RC_FILE_ROOTS 边界检查 (rc_features 与 rc_v22 共用)
const fs = require('fs');
const path = require('path');

const FILE_ROOTS = (process.env.RC_FILE_ROOTS || 'C:/Users/Administrator/Desktop;C:/Users/Administrator/Documents;C:/远程控制')
  .split(';').map(s => s.trim()).filter(Boolean);
function resolveAllowedRoots() {
  return FILE_ROOTS.map(r => { try { return fs.realpathSync(path.resolve(r)).toLowerCase(); } catch (e) { return null; } }).filter(Boolean);
}
function isPathAllowed(resolved) {
  let real;
  try { real = fs.realpathSync(resolved).toLowerCase(); } catch (e) { return false; }
  return resolveAllowedRoots().some(root => real === root || real.startsWith(root + path.sep));
}
function denyIfNotAllowed(resolved) {
  if (!isPathAllowed(resolved)) {
    return { error: '路径不在允许的访问范围内 (' + FILE_ROOTS.join('; ') + ')' };
  }
  return null;
}
module.exports = { FILE_ROOTS, isPathAllowed, denyIfNotAllowed };
