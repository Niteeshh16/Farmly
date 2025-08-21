require('dotenv').config();
const express = require('express');
const mysql = require('mysql2');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve frontend static files
app.use(express.static(path.join(__dirname, 'Frontend')));
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// MySQL connection
const db = mysql.createConnection({
  host: process.env.DB_HOST,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD
});

// Connect & create database if not exists
db.connect(err => {
  if (err) throw err;
  console.log('MySQL connected');
  db.query(`CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME}\``, err => {
    if (err) throw err;
    console.log('Database ready');
    db.changeUser({ database: process.env.DB_NAME }, err => {
      if (err) throw err;
      createTables();
    });
  });
});

// Create tables
function createTables() {
  const usersTable = `
    CREATE TABLE IF NOT EXISTS users (
      user_id INT PRIMARY KEY AUTO_INCREMENT,
      name VARCHAR(100),
      email VARCHAR(100) UNIQUE,
      password_hash VARCHAR(255),
      phone VARCHAR(20),
      role ENUM('farmer','buyer','worker') NOT NULL,
      location VARCHAR(100)
    )`;

  const cropsTable = `
    CREATE TABLE IF NOT EXISTS crops (
      crop_id INT PRIMARY KEY AUTO_INCREMENT,
      crop_name VARCHAR(100) UNIQUE NOT NULL
    )`;

  const listingsTable = `
    CREATE TABLE IF NOT EXISTS listings (
      listing_id INT PRIMARY KEY AUTO_INCREMENT,
      user_id INT,
      crop_id INT,
      description TEXT,
      price DECIMAL(10,2),
      quantity INT,
      image_url VARCHAR(255),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (crop_id) REFERENCES crops(crop_id) ON DELETE CASCADE
    )`;

  const sharePostsTable = `
    CREATE TABLE IF NOT EXISTS shareposts (
      post_id INT PRIMARY KEY AUTO_INCREMENT,
      user_id INT,
      content TEXT,
      image_url VARCHAR(255),
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    )`;

  const postLikesTable = `
    CREATE TABLE IF NOT EXISTS post_likes (
      like_id INT PRIMARY KEY AUTO_INCREMENT,
      user_id INT,
      post_id INT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY unique_like (user_id, post_id),
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (post_id) REFERENCES shareposts(post_id) ON DELETE CASCADE
    )`;

  const postCommentsTable = `
    CREATE TABLE IF NOT EXISTS post_comments (
      comment_id INT PRIMARY KEY AUTO_INCREMENT,
      user_id INT,
      post_id INT,
      comment TEXT,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
      FOREIGN KEY (post_id) REFERENCES shareposts(post_id) ON DELETE CASCADE
    )`;

  const workerPostsTable = `
    CREATE TABLE IF NOT EXISTS worker_posts (
      worker_post_id INT PRIMARY KEY AUTO_INCREMENT,
      user_id INT,
      type ENUM('need_worker','available_worker') NOT NULL,
      work_type VARCHAR(100),
      location VARCHAR(100),
      work_date DATE,
      description TEXT,
      FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE
    )`;

  db.query(usersTable);
  db.query(cropsTable);
  db.query(listingsTable);
  db.query(sharePostsTable);
  db.query(postLikesTable);
  db.query(postCommentsTable);
  db.query(workerPostsTable);
  console.log('Tables ready');
}

// Multer for image uploads
const storage = multer.diskStorage({
  destination: function(req, file, cb) {
    const uploadDir = path.join(__dirname, 'uploads');
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
    cb(null, uploadDir);
  },
  filename: function(req, file, cb) {
    const uniqueName = Date.now() + '-' + file.originalname;
    cb(null, uniqueName);
  }
});
const upload = multer({ storage });

// JWT middleware
function authenticateToken(req, res, next) {
  const token = req.headers['authorization']?.split(' ')[1];
  if (!token) return res.sendStatus(401);
  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
}

// -------------------- Auth --------------------
app.post('/api/register', async (req, res) => {
  const { name, email, password, phone, role, location } = req.body;
  const hash = await bcrypt.hash(password, 10);
  db.query('INSERT INTO users (name, email, password_hash, phone, role, location) VALUES (?,?,?,?,?,?)',
    [name, email, hash, phone, role, location],
    err => {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ message: 'User registered' });
    }
  );
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  db.query('SELECT * FROM users WHERE email = ?', [email], async (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    if (!results.length) return res.status(401).json({ error: 'Invalid credentials' });
    const user = results[0];
    const match = await bcrypt.compare(password, user.password_hash);
    if (match) {
      const token = jwt.sign({ id: user.user_id, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1h' });
      res.json({ token });
    } else res.status(401).json({ error: 'Invalid credentials' });
  });
});

// -------------------- Crops & Listings --------------------
app.post('/api/crops', authenticateToken, (req, res) => {
  const { crop_name } = req.body;
  db.query('INSERT INTO crops (crop_name) VALUES (?)', [crop_name], err => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Crop added' });
  });
});

app.post('/api/listings', authenticateToken, upload.single('image'), (req, res) => {
  const { crop_name, description, price, quantity } = req.body;
  if (!crop_name || !description || !price || !quantity) return res.status(400).json({ error: 'Missing required fields' });
  const image_url = req.file ? `/uploads/${req.file.filename}` : null;

  db.query('SELECT crop_id FROM crops WHERE crop_name = ?', [crop_name], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    if (results.length > 0) insertListing(results[0].crop_id);
    else db.query('INSERT INTO crops (crop_name) VALUES (?)', [crop_name], (err, result) => {
      if (err) return res.status(500).json({ error: err.message });
      insertListing(result.insertId);
    });
  });

  function insertListing(crop_id) {
    db.query(
      'INSERT INTO listings (user_id, crop_id, description, price, quantity, image_url) VALUES (?,?,?,?,?,?)',
      [req.user.id, crop_id, description, price, quantity, image_url],
      err => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Listing created' });
      }
    );
  }
});

app.get('/api/listings', (req, res) => {
  db.query(`
    SELECT l.listing_id, c.crop_name, l.description, l.price, l.quantity, l.image_url
    FROM listings l
    JOIN crops c ON l.crop_id = c.crop_id
  `, (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// -------------------- Share Posts --------------------
app.post('/api/shareposts', authenticateToken, upload.single('image'), (req, res) => {
  const { content } = req.body;
  if (!content) return res.status(400).json({ error: 'Post content required' });
  const image_url = req.file ? `/uploads/${req.file.filename}` : null;
  db.query('INSERT INTO shareposts (user_id, content, image_url) VALUES (?,?,?)', [req.user.id, content, image_url], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Post created' });
  });
});

app.get('/api/shareposts', (req, res) => {
  db.query(`
    SELECT sp.post_id, sp.content, sp.image_url, sp.created_at, u.name,
      (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = sp.post_id) AS likes
    FROM shareposts sp
    JOIN users u ON sp.user_id = u.user_id
    ORDER BY sp.created_at DESC
  `, (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// Likes
app.post('/api/shareposts/:postId/like', authenticateToken, (req, res) => {
  const { postId } = req.params;
  db.query('INSERT INTO post_likes (user_id, post_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE created_at=CURRENT_TIMESTAMP', [req.user.id, postId], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Post liked' });
  });
});

app.delete('/api/shareposts/:postId/like', authenticateToken, (req, res) => {
  const { postId } = req.params;
  db.query('DELETE FROM post_likes WHERE user_id=? AND post_id=?', [req.user.id, postId], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Like removed' });
  });
});

// Comments
app.post('/api/shareposts/:postId/comment', authenticateToken, (req, res) => {
  const { postId } = req.params;
  const { comment } = req.body;
  if (!comment) return res.status(400).json({ error: 'Comment cannot be empty' });
  db.query('INSERT INTO post_comments (user_id, post_id, comment) VALUES (?,?,?)', [req.user.id, postId, comment], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Comment added' });
  });
});

app.get('/api/shareposts/:postId/comments', (req, res) => {
  const { postId } = req.params;
  db.query('SELECT c.comment_id, c.comment, c.created_at, u.name FROM post_comments c JOIN users u ON c.user_id=u.user_id WHERE c.post_id=? ORDER BY c.created_at ASC', [postId], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// -------------------- Worker Posts --------------------
app.post('/api/workers', authenticateToken, (req, res) => {
  const { type, work_type, location, work_date, description } = req.body;
  if (!type || !work_type || !location || !work_date) return res.status(400).json({ error: 'Missing required fields' });
  db.query('INSERT INTO worker_posts (user_id, type, work_type, location, work_date, description) VALUES (?,?,?,?,?,?)',
    [req.user.id, type, work_type, location, work_date, description],
    (err) => {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ message: 'Worker post created' });
    }
  );
});

app.get('/api/workers', (req, res) => {
  db.query('SELECT w.*, u.name, u.role FROM worker_posts w JOIN users u ON w.user_id=u.user_id ORDER BY w.work_date ASC', (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// -------------------- Chat --------------------
app.post('/api/chat', authenticateToken, (req, res) => {
  const { receiver_id, message } = req.body;
  if (!receiver_id || !message) return res.status(400).json({ error: 'Missing fields' });
  db.query('INSERT INTO chat (sender_id, receiver_id, message) VALUES (?,?,?)', [req.user.id, receiver_id, message], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ message: 'Message sent' });
  });
});

app.get('/api/chat/:withId', authenticateToken, (req, res) => {
  const { withId } = req.params;
  db.query('SELECT c.*, u.name AS sender_name FROM chat c JOIN users u ON c.sender_id=u.user_id WHERE (sender_id=? AND receiver_id=?) OR (sender_id=? AND receiver_id=?) ORDER BY c.created_at ASC', [req.user.id, withId, withId, req.user.id], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// -------------------- Server --------------------
app.listen(process.env.PORT, () => {
  console.log(`Server running on port ${process.env.PORT}`);
});
