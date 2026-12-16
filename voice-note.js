// WhatsApp voice notes (ptt:true) must be OGG/Opus. Sending an MP3 buffer
// with ptt:true makes the phone show "This audio isn't available because
// something is wrong with the audio file." (the .tts bug). Convert any
// audio buffer to a proper Opus voice note with ffmpeg (installed via
// nixpacks.toml on Railway) before sending.
const { spawn } = require('child_process');

function toOpusVoiceNote(buffer) {
  return new Promise((resolve, reject) => {
    if (!buffer || !buffer.length) return reject(new Error('empty audio buffer'));
    const ff = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'error',
      '-i', 'pipe:0',
      '-vn',
      '-c:a', 'libopus',
      '-b:a', '32k',
      '-ar', '48000',
      '-ac', '1',
      '-application', 'voip',
      '-f', 'ogg',
      'pipe:1',
    ]);
    const out = [];
    let err = '';
    const timer = setTimeout(() => { try { ff.kill('SIGKILL'); } catch {} }, 60000);
    ff.stdout.on('data', (d) => out.push(d));
    ff.stderr.on('data', (d) => { err += d.toString(); });
    ff.on('error', (e) => { clearTimeout(timer); reject(e); });
    ff.on('close', (code) => {
      clearTimeout(timer);
      const opus = Buffer.concat(out);
      if (code !== 0 || !opus.length) {
        return reject(new Error('ffmpeg opus conversion failed: ' + err.slice(0, 300)));
      }
      resolve(opus);
    });
    ff.stdin.on('error', () => {});
    ff.stdin.end(buffer);
  });
}

// Send a buffer as a playable WhatsApp voice note. If conversion ever
// fails, fall back to a plain MP3 audio message (ptt:false) so the user
// still gets playable audio instead of a broken voice note.
async function sendVoiceNote(sock, chat, buffer, quoted) {
  try {
    const opus = await toOpusVoiceNote(buffer);
    return await sock.sendMessage(chat, {
      audio: opus,
      mimetype: 'audio/ogg; codecs=opus',
      ptt: true,
      fileName: 'voice.ogg',
    }, quoted ? { quoted } : undefined);
  } catch (e) {
    console.error('[voice-note] opus conversion failed, sending mp3 audio:', e.message);
    return await sock.sendMessage(chat, {
      audio: buffer,
      mimetype: 'audio/mpeg',
      ptt: false,
      fileName: 'audio.mp3',
    }, quoted ? { quoted } : undefined);
  }
}

module.exports = { toOpusVoiceNote, sendVoiceNote };
