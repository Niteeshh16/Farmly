// Signup form
document.getElementById('signupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('signupMessage');
  msg.textContent = '';
  msg.style.color = '';

  const name = document.getElementById('signupName').value.trim();
  const email = document.getElementById('signupEmail').value.trim();
  const phone = document.getElementById('signupPhone').value.trim();
  const role = document.getElementById('signupRole').value;
  const location = document.getElementById('signupLocation').value.trim();
  const password = document.getElementById('signupPassword').value;
  const confirmPassword = document.getElementById('signupConfirmPassword').value;

  if (password !== confirmPassword) {
    msg.textContent = "Passwords don't match";
    msg.style.color = 'red';
    return;
  }

  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({name, email, password, phone, role, location})
    });
    const data = await res.json();
    if (res.ok) {
      msg.textContent = 'Registration successful! You can login now.';
      msg.style.color = 'lightgreen';
      e.target.reset();
    } else {
      msg.textContent = data.error || 'Registration failed.';
      msg.style.color = 'red';
    }
  } catch {
    msg.textContent = 'Server error. Please try later.';
    msg.style.color = 'red';
  }
});

// Login form
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = document.getElementById('loginMessage');
  msg.textContent = '';
  msg.style.color = '';

  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;

  try {
    const res = await fetch('/api/login', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify({email, password})
    });
    const data = await res.json();
    if (res.ok && data.token) {
      localStorage.setItem('token', data.token);
      msg.textContent = 'Login successful! Redirecting...';
      msg.style.color = 'lightgreen';
      setTimeout(() => {
        window.location.href = '/dashboard.html'; // redirect to your dashboard page
      }, 1500);
    } else {
      msg.textContent = data.error || 'Login failed.';
      msg.style.color = 'red';
    }
  } catch {
    msg.textContent = 'Server error. Please try later.';
    msg.style.color = 'red';
  }
});
