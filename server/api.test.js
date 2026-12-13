import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createServer} from 'node:http';
import {mkdtemp, rm} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const serverFile = fileURLToPath(new URL('./index.js', import.meta.url));

async function findAvailablePort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const {port} = server.address();
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  return port;
}

async function startApi(env) {
  const child = spawn(process.execPath, [serverFile], {
    cwd: projectRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk;
  });
  child.stderr.on('data', (chunk) => {
    output += chunk;
  });

  const baseUrl = `http://127.0.0.1:${env.PORT}`;
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode !== null) {
      throw new Error(`API process exited before starting:\n${output}`);
    }
    try {
      const response = await fetch(`${baseUrl}/api/rooms`);
      if (response.ok) return {child, baseUrl};
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  child.kill();
  throw new Error(`API did not start in time:\n${output}`);
}

async function stopApi(child) {
  if (child.exitCode !== null) return;
  const exited = once(child, 'exit');
  child.kill();
  await exited;
}

test('deactivation preserves booking history and survives restart', {timeout: 20000}, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'booking-room-api-'));
  const databasePath = path.join(directory, 'legacy.db');
  const database = new DatabaseSync(databasePath);
  database.exec(`
    CREATE TABLE rooms (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, capacity INTEGER NOT NULL
    );
    CREATE TABLE bookings (
      id INTEGER PRIMARY KEY, room_id INTEGER NOT NULL REFERENCES rooms(id), owner TEXT NOT NULL,
      title TEXT NOT NULL, date TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL,
      cancelled_at TEXT
    );
    INSERT INTO rooms (id, name, capacity) VALUES (1, 'Phòng kiểm thử', 8);
    INSERT INTO bookings (id, room_id, owner, title, date, start_time, end_time, cancelled_at)
    VALUES (11, 1, 'Nam', 'Lịch đã hủy', '2026-12-10', '09:00', '10:00', '2026-12-09T08:00:00.000Z');
    INSERT INTO bookings (id, room_id, owner, title, date, start_time, end_time)
    VALUES (12, 1, 'Hà', 'Lịch sắp tới', '2026-12-15', '14:00', '15:00');
  `);
  database.close();

  const env = {
    ...process.env,
    BOOKING_DB_PATH: databasePath,
    PORT: String(await findAvailablePort()),
  };
  let api;

  try {
    api = await startApi(env);
    const roomsResponse = await fetch(`${api.baseUrl}/api/rooms`);
    const [room] = await roomsResponse.json();
    assert.equal(room.isActive, true);

    const historyUrl = `${api.baseUrl}/api/bookings?roomId=1&includeCancelled=true`;
    const beforeResponse = await fetch(historyUrl);
    const before = await beforeResponse.json();
    assert.deepEqual(before.map((booking) => booking.id), [11, 12]);
    assert.ok(before[0].cancelledAt);
    assert.equal(before[1].cancelledAt, null);

    const deactivateResponse = await fetch(`${api.baseUrl}/api/rooms/1/deactivate`, {method: 'PATCH'});
    assert.equal(deactivateResponse.status, 200);

    const afterResponse = await fetch(historyUrl);
    const after = await afterResponse.json();
    const withoutRoomStatus = (bookings) => bookings.map(({roomIsActive, ...booking}) => booking);
    assert.deepEqual(withoutRoomStatus(after), withoutRoomStatus(before));
    assert.ok(after.every((booking) => !booking.roomIsActive));

    const bookingResponse = await fetch(`${api.baseUrl}/api/bookings`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        roomId: 1,
        owner: 'Nam',
        title: 'Dat truc tiep',
        date: '2027-01-05',
        startTime: '11:00',
        endTime: '12:00',
      }),
    });
    assert.equal(bookingResponse.status, 409);

    const rescheduleResponse = await fetch(`${api.baseUrl}/api/bookings/12/reschedule`, {
      method: 'PATCH',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({startTime: '15:00', endTime: '16:00'}),
    });
    assert.equal(rescheduleResponse.status, 409);

    await stopApi(api.child);
    api = await startApi(env);

    const reloadedRoomsResponse = await fetch(`${api.baseUrl}/api/rooms`);
    const [reloadedRoom] = await reloadedRoomsResponse.json();
    assert.equal(reloadedRoom.isActive, false);

    const reloadedHistoryResponse = await fetch(historyUrl);
    const reloadedHistory = await reloadedHistoryResponse.json();
    assert.deepEqual(withoutRoomStatus(reloadedHistory), withoutRoomStatus(before));
    assert.ok(reloadedHistory.every((booking) => !booking.roomIsActive));
  } finally {
    if (api) await stopApi(api.child);
    await rm(directory, {recursive: true, force: true});
  }
});
