import http from 'node:http';

function request(options, body = null) {
  return new Promise((resolve, reject) => {
    const payload = body ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
    const reqOptions = {
      ...options,
      headers: {
        ...(options.headers || {}),
        ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
      }
    };
    const req = http.request(reqOptions, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        let parsed = null;
        try {
          parsed = JSON.parse(data);
        } catch {
          parsed = data;
        }
        resolve({
          status: res.statusCode,
          headers: res.headers,
          data: parsed,
          cookies: res.headers['set-cookie'] || []
        });
      });
    });

    req.on('error', reject);
    if (payload) {
      req.write(payload);
    }
    req.end();
  });
}

function extractCookie(cookies, name) {
  for (const c of cookies) {
    const parts = c.split(';')[0].split('=');
    if (parts[0].trim() === name) {
      return parts.slice(1).join('=');
    }
  }
  return null;
}

async function verifyAuthLogic() {
  console.log('🧪 VERIFYING NEXUS SIGN IN & SIGN UP (AUTH) LOGIC\n');
  const timestamp = Date.now().toString().slice(-6);
  const testUser = `auth_test_${timestamp}`;
  const testEmail = `auth_test_${timestamp}@example.com`;
  const testPass = 'SecurePass123!';

  // Test 1: Sign-up validation - Passwords mismatch
  console.log('--- TEST 1: Sign-up Password Mismatch Validation ---');
  const res1 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/register/',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    username: testUser,
    email: testEmail,
    password: testPass,
    password_confirm: 'DifferentPass123!'
  });
  console.log(`Status: ${res1.status}`);
  if (res1.status === 400 && res1.data?.password_confirm) {
    console.log('✅ PASS: Rejected mismatched passwords:', res1.data.password_confirm);
  } else {
    console.error('❌ FAIL: Did not properly reject password mismatch:', res1.data);
    process.exit(1);
  }

  // Test 2: Sign-up validation - Short password (< 8 chars)
  console.log('\n--- TEST 2: Sign-up Short Password Validation ---');
  const res2 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/register/',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    username: testUser,
    email: testEmail,
    password: '123',
    password_confirm: '123'
  });
  console.log(`Status: ${res2.status}`);
  if (res2.status === 400 && res2.data?.password) {
    console.log('✅ PASS: Rejected short password:', res2.data.password);
  } else {
    console.error('❌ FAIL: Did not reject short password:', res2.data);
    process.exit(1);
  }

  // Test 3: Valid Sign-up
  console.log('\n--- TEST 3: Valid Sign-up (Registration) ---');
  const res3 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/register/',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    username: testUser,
    email: testEmail,
    display_name: 'Auth Test User',
    password: testPass,
    password_confirm: testPass
  });
  console.log(`Status: ${res3.status}`);
  const hasSession = extractCookie(res3.cookies, 'sessionid');
  if (res3.status === 201 && hasSession && res3.data?.username === testUser.toLowerCase()) {
    console.log(`✅ PASS: Registered user '${res3.data.username}' with active session cookie: ${hasSession.slice(0, 10)}...`);
  } else {
    console.error('❌ FAIL: Registration failed:', res3.data);
    process.exit(1);
  }

  // Test 4: Sign-up Duplicate username rejection
  console.log('\n--- TEST 4: Duplicate Username Rejection ---');
  const res4 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/register/',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    username: testUser,
    email: `unique_${timestamp}@example.com`,
    password: testPass,
    password_confirm: testPass
  });
  console.log(`Status: ${res4.status}`);
  if (res4.status === 400 && res4.data?.username) {
    console.log('✅ PASS: Rejected duplicate username:', res4.data.username);
  } else {
    console.error('❌ FAIL: Allowed duplicate username:', res4.data);
    process.exit(1);
  }

  // Test 5: Sign-in Invalid Credentials
  console.log('\n--- TEST 5: Sign-in Invalid Password ---');
  const res5 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/login/',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    username_or_email: testUser,
    password: 'WrongPassword999!'
  });
  console.log(`Status: ${res5.status}`);
  if (res5.status === 400 && res5.data?.non_field_errors) {
    console.log('✅ PASS: Rejected invalid password:', res5.data.non_field_errors);
  } else {
    console.error('❌ FAIL: Allowed invalid password:', res5.data);
    process.exit(1);
  }

  // Test 6: Sign-in via Username (case-insensitive)
  console.log('\n--- TEST 6: Sign-in via Uppercase Username ---');
  const res6 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/login/',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    username_or_email: testUser.toUpperCase(),
    password: testPass
  });
  console.log(`Status: ${res6.status}`);
  const loginSession6 = extractCookie(res6.cookies, 'sessionid');
  if (res6.status === 200 && loginSession6) {
    console.log(`✅ PASS: Successfully signed in using uppercase username. Session: ${loginSession6.slice(0, 10)}...`);
  } else {
    console.error('❌ FAIL: Login via uppercase username failed:', res6.data);
    process.exit(1);
  }

  // Test 7: Sign-in via Email (case-insensitive)
  console.log('\n--- TEST 7: Sign-in via Uppercase Email ---');
  const res7 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/login/',
    method: 'POST',
    headers: { 'Content-Type': 'application/json' }
  }, {
    username_or_email: testEmail.toUpperCase(),
    password: testPass
  });
  console.log(`Status: ${res7.status}`);
  const loginSession7 = extractCookie(res7.cookies, 'sessionid');
  const authHeaders = {
    'Cookie': `sessionid=${loginSession7}; csrftoken=${extractCookie(res7.cookies, 'csrftoken') || ''}`
  };
  if (res7.status === 200 && loginSession7) {
    console.log(`✅ PASS: Successfully signed in using uppercase email. User: ${res7.data.username}`);
  } else {
    console.error('❌ FAIL: Login via email failed:', res7.data);
    process.exit(1);
  }

  // Test 8: Session Check when Authenticated
  console.log('\n--- TEST 8: Session Check (/api/auth/session/) Authenticated ---');
  const res8 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/session/',
    method: 'GET',
    headers: authHeaders
  });
  console.log(`Status: ${res8.status}`);
  if (res8.status === 200 && res8.data?.authenticated && res8.data?.user?.username === testUser.toLowerCase()) {
    console.log(`✅ PASS: Session active for user '${res8.data.user.username}'`);
  } else {
    console.error('❌ FAIL: Session check failed:', res8.data);
    process.exit(1);
  }

  // Test 9: Sign-out (Logout)
  console.log('\n--- TEST 9: Sign-out (Logout) ---');
  const res9 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/logout/',
    method: 'POST',
    headers: {
      ...authHeaders,
      'X-CSRFToken': extractCookie(res7.cookies, 'csrftoken') || ''
    }
  });
  console.log(`Status: ${res9.status}`);
  if (res9.status === 200) {
    console.log('✅ PASS: Logout successful');
  } else {
    console.error('❌ FAIL: Logout failed:', res9.data);
    process.exit(1);
  }

  // Test 10: Session Check after Logout
  console.log('\n--- TEST 10: Session Check after Logout ---');
  const res10 = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/session/',
    method: 'GET',
    headers: authHeaders
  });
  console.log(`Status: ${res10.status}`);
  if (res10.status === 200 && !res10.data?.authenticated && res10.data?.user === null) {
    console.log('✅ PASS: Session verified destroyed after logout.');
  } else {
    console.error('❌ FAIL: Session still active after logout:', res10.data);
    process.exit(1);
  }

  console.log('\n🏆 ALL 10 SIGN IN & SIGN UP (AUTH) TESTS PASSED FLAWLESSLY!');
}

verifyAuthLogic().catch(err => {
  console.error('Auth verification error:', err);
  process.exit(1);
});
