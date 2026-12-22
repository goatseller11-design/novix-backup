import {DatabaseSync} from 'node:sqlite';
import {createDecipheriv} from 'node:crypto';
import {readFileSync, realpathSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const [command, value, ...extra] = process.argv.slice(2);
function main() {
  if (extra.length || !['reports','show','ban','unban'].includes(command) ||
      (command==='reports' ? value!==undefined : !value)) {
    throw Error('Usage: node chat-moderation.mjs reports | show REPORT_ROWID | ban USERNAME | unban USERNAME');
  }
  const directory = realpathSync(process.env.NOVIX_CHAT_DATA_DIR ??
    fileURLToPath(new URL('./data/novix-chat/',import.meta.url)));
  const db = new DatabaseSync(path.join(directory,'chat.sqlite'), {readOnly:command==='reports'||command==='show'});
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000');
    if (command==='reports') {
      console.table(db.prepare(`SELECT r.rowid AS report, r.created, r.post, u.username AS target
        FROM chat_abuse r LEFT JOIN users u ON u.id=r.target ORDER BY r.created DESC LIMIT 100`).all());
      return;
    }
    if (command==='show') {
      const report = db.prepare('SELECT * FROM chat_abuse WHERE rowid=?').get(value);
      if (!report) throw Error('Report unavailable.');
      const [version, nonce, tag, encrypted] = report.evidence.split(':');
      if (version!=='nv1') throw Error('Unknown evidence format.');
      const decipher = createDecipheriv('aes-256-gcm',readFileSync(path.join(directory,'message-key.bin')),Buffer.from(nonce,'base64'));
      decipher.setAAD(Buffer.from('report-body'));
      decipher.setAuthTag(Buffer.from(tag,'base64'));
      const evidence=JSON.parse(Buffer.concat([decipher.update(Buffer.from(encrypted,'base64')),decipher.final()]).toString());
      delete report.evidence;
      console.log(JSON.stringify({...report,...evidence},null,2));
      return;
    }
    const user=db.prepare('SELECT id,username FROM users WHERE username=?').get(value);
    if (!user) throw Error('Account unavailable.');
    db.exec('BEGIN IMMEDIATE');
    try {
      if (command==='ban') {
        db.prepare('INSERT OR IGNORE INTO chat_bans VALUES(?)').run(user.id);
        db.prepare('DELETE FROM sessions WHERE user=?').run(user.id);
      } else db.prepare('DELETE FROM chat_bans WHERE user=?').run(user.id);
      db.exec('COMMIT');
    } catch(error) {
      db.exec('ROLLBACK');
      throw error;
    }
    console.log(JSON.stringify({action:command,username:user.username}));
  } finally { db.close(); }
}
try { main(); } catch (error) { console.error(error.message); process.exitCode=1; }
