// server.js
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const multer = require('multer');
const csvParse = require('csv-parse/lib/sync');
const fs = require('fs');
const bodyParser = require('body-parser');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const dbFile = path.join(__dirname,'inventory.db');
const dbExists = fs.existsSync(dbFile);
const db = new sqlite3.Database(dbFile);

if(!dbExists){
  db.serialize(() => {
    db.run(`CREATE TABLE products (
      id TEXT PRIMARY KEY,
      part_number TEXT,
      name TEXT,
      description TEXT,
      price REAL,
      stock INTEGER,
      datasheet_url TEXT
    )`);
    db.run(`CREATE TABLE orders (
      order_id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id TEXT,
      qty INTEGER,
      created_at TEXT
    )`);
  });
}

app.get('/api/products', (req,res) => {
  const q = (req.query.q||'').trim();
  if(!q) return res.json([]);
  const qLower = q.toLowerCase();
  db.all(`SELECT * FROM products WHERE LOWER(part_number)=? LIMIT 20`, [qLower], (err, exact) => {
    if(err) return res.status(500).json({error:err.message});
    if(exact && exact.length){
      return res.json(exact);
    }
    db.all(`SELECT * FROM products WHERE LOWER(part_number) LIKE ? OR LOWER(name) LIKE ? LIMIT 50`,
      [`%${qLower}%`,`%${qLower}%`], (err2, rows) => {
      if(err2) return res.status(500).json({error:err2.message});
      res.json(rows);
    });
  });
});

app.get('/api/products/:id', (req,res) => {
  db.get(`SELECT * FROM products WHERE id = ?`, [req.params.id], (err,row) => {
    if(err) return res.status(500).json({error:err.message});
    if(!row) return res.status(404).send('Not found');
    res.json(row);
  });
});

app.post('/api/orders', (req,res) => {
  const {product_id, qty} = req.body;
  const created = new Date().toISOString();
  db.run(`INSERT INTO orders (product_id, qty, created_at) VALUES (?, ?, ?)`,
    [product_id, qty||1, created], function(err){
    if(err) return res.status(500).json({error:err.message});
    db.run(`UPDATE products SET stock = stock - ? WHERE id = ?`, [qty||1, product_id]);
    res.json({order_id: this.lastID});
  });
});

const upload = multer({dest: 'tmp/'});
app.post('/api/admin/upload', upload.single('file'), (req,res) => {
  const csv = fs.readFileSync(req.file.path);
  const records = csvParse(csv, {columns:true, skip_empty_lines:true});
  const stmt = db.prepare(`INSERT OR REPLACE INTO products
    (id,part_number,name,description,price,stock,datasheet_url)
    VALUES (?,?,?,?,?,?,?)`);
  db.serialize(() => {
    records.forEach(r => {
      stmt.run([
        r.id || r.part_number,
        r.part_number,
        r.name,
        r.description || '',
        parseFloat(r.price) || null,
        parseInt(r.stock||0),
        r.datasheet_url || null
      ]);
    });
    stmt.finalize();
    fs.unlinkSync(req.file.path);
    res.json({imported: records.length});
  });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log('Server running on ' + port));