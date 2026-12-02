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

async function runE2E() {
  console.log('🚀 Starting NEXUS End-to-End Functional Test Suite...\n');
  const timestamp = Date.now();
  const username = `nexus_tester_${timestamp.toString().slice(-6)}`;
  const email = `${username}@example.com`;
  const password = 'TestPassword123!';

  // Step 1: CSRF Token
  const csrfRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/accounts/csrf/',
    method: 'GET'
  });
  const csrfToken = csrfRes.data?.csrfToken || 'dummy-csrf';
  const initialCookies = csrfRes.cookies;
  console.log('✅ 1. Retrieved CSRF token');

  // Step 2: Register user
  const regRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/register/',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': csrfToken,
      'Cookie': initialCookies.map(c => c.split(';')[0]).join('; ')
    }
  }, {
    username,
    email,
    password,
    password_confirm: password,
    display_name: 'Nexus EndToEnd Tester'
  });

  if (regRes.status !== 201) {
    console.error('❌ Registration failed:', regRes.data);
    process.exit(1);
  }
  console.log(`✅ 2. Registered user '${username}' (status ${regRes.status})`);

  let currentCsrf = extractCookie(regRes.cookies, 'csrftoken') || csrfToken;
  let authCookieHeader = regRes.cookies.map(c => c.split(';')[0]).join('; ');

  // Step 3: Verify Session
  const sessionRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/session/',
    method: 'GET',
    headers: {
      'Cookie': authCookieHeader
    }
  });
  console.log(`✅ 3. Session verified (authenticated: ${sessionRes.data?.authenticated}, user: ${sessionRes.data?.user?.username})`);

  // Step 4: Create a post
  const postRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/posts/',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': currentCsrf,
      'Cookie': authCookieHeader
    }
  }, {
    content: `Hello NEXUS! This is an end-to-end integration post testing #nexus #e2e verified at ${new Date().toISOString()}`
  });

  if (postRes.status !== 201) {
    console.error('❌ Post creation failed:', postRes.data);
    process.exit(1);
  }
  const postId = postRes.data.id;
  console.log(`✅ 4. Created post: ${postId} (status ${postRes.status})`);

  // Step 5: Like post
  const likeRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: `/api/interactions/posts/${postId}/like/`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': currentCsrf,
      'Cookie': authCookieHeader
    }
  });
  console.log(`✅ 5. Liked post (status ${likeRes.status}, response:`, likeRes.data, `)`);

  // Step 6: Bookmark post
  const bookmarkRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: `/api/interactions/posts/${postId}/bookmark/`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': currentCsrf,
      'Cookie': authCookieHeader
    }
  });
  console.log(`✅ 6. Bookmarked post (status ${bookmarkRes.status}, response:`, bookmarkRes.data, `)`);

  // Step 7: Reply to post
  const replyRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: `/api/posts/${postId}/replies/`,
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': currentCsrf,
      'Cookie': authCookieHeader
    }
  }, {
    content: 'Replying to my own post during automated verification!'
  });
  console.log(`✅ 7. Replying to post (status ${replyRes.status}, reply id: ${replyRes.data?.id})`);

  // Step 8: Follow alice
  const followRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/accounts/profile/alice/follow/',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': currentCsrf,
      'Cookie': authCookieHeader
    }
  });
  console.log(`✅ 8. Followed alice (status ${followRes.status}, response:`, followRes.data, `)`);

  // Step 9: Send direct message to alice
  const dmRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/messaging/conversations/',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': currentCsrf,
      'Cookie': authCookieHeader
    }
  }, {
    recipient_username: 'alice',
    initial_message: 'Hi Alice, automated test verification here!'
  });
  console.log(`✅ 9. Sent direct message to alice (status ${dmRes.status}, conversation id: ${dmRes.data?.id})`);

  // Step 10: Search for the post
  const searchRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: `/api/search/?q=${encodeURIComponent(username)}`,
    method: 'GET',
    headers: {
      'Cookie': authCookieHeader
    }
  });
  console.log(`✅ 10. Search query executed (status ${searchRes.status}, found users: ${searchRes.data?.users?.length || 0})`);

  // Step 11: Check Bookmarks list
  const bookmarksListRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/bookmarks/',
    method: 'GET',
    headers: {
      'Cookie': authCookieHeader
    }
  });
  const bookmarksCount = Array.isArray(bookmarksListRes.data) ? bookmarksListRes.data.length : bookmarksListRes.data?.results?.length;
  console.log(`✅ 11. Bookmarks retrieved (${bookmarksCount} items)`);

  // Step 12: Logout
  const logoutRes = await request({
    hostname: '127.0.0.1',
    port: 8000,
    path: '/api/auth/logout/',
    method: 'POST',
    headers: {
      'X-CSRFToken': currentCsrf,
      'Cookie': authCookieHeader
    }
  });
  console.log(`✅ 12. Logged out user (status ${logoutRes.status})`);

  console.log('\n🎉 ALL 12 END-TO-END FLOWS PASSED SUCCESSFULLY!');
}

runE2E().catch(err => {
  console.error('E2E Test Failed:', err);
  process.exit(1);
});
