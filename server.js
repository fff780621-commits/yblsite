const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const socketIo = require('socket.io');
const multer = require('multer');
const path = require('path');
const os = require('os');

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST", "DELETE"],
    credentials: true
  }
});

// Middleware
app.use(cors({
  origin: "*",
  credentials: true
}));
app.use(express.json());
app.use(express.static('frontend'));
app.use('/uploads', express.static('uploads'));

// MongoDB 연결
mongoose.connect('mongodb+srv://dbuser:rokaarmy1@cluster0.ptxz7ls.mongodb.net/ybl-gallery', {
  useNewUrlParser: true,
  useUnifiedTopology: true
}).then(() => console.log('✅ MongoDB 연결 성공'))
  .catch(err => console.error('❌ MongoDB 연결 실패:', err));

// 파일 업로드 설정
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + path.extname(file.originalname));
  }
});
const upload = multer({ storage });

// Models
const userSchema = new mongoose.Schema({
  username: { type: String, required: true, unique: true },
  password: { type: String, required: true },
  nickname: { type: String, required: true },
  profileImage: { type: String, default: '' },
  rank: { type: String, default: '언랭' },
  exp: { type: Number, default: 0 },
  cash: { type: Number, default: 0 },
  deviceId: { type: String, required: true },
  warnings: { type: Number, default: 0 },
  isAdmin: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now }
});

const postSchema = new mongoose.Schema({
  author: { type: String, required: true },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  content: { type: String, required: true },
  images: [String],
  likes: { type: Number, default: 0 },
  likedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  comments: [{
    author: String,
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    content: String,
    createdAt: { type: Date, default: Date.now }
  }],
  createdAt: { type: Date, default: Date.now }
});

const giftSchema = new mongoose.Schema({
  name: { type: String, required: true },
  icon: { type: String, required: true },
  price: { type: Number, required: true },
  exp: { type: Number, required: true },
  createdAt: { type: Date, default: Date.now }
});

const User = mongoose.model('User', userSchema);
const Post = mongoose.model('Post', postSchema);
const Gift = mongoose.model('Gift', giftSchema);

// 랭크 계산 함수
const calculateRank = (exp) => {
  if (exp < 100) return '언랭';
  if (exp < 500) return '초연';
  if (exp < 1500) return '유수';
  if (exp < 3500) return '파동';
  if (exp < 7000) return '궤도';
  if (exp < 15000) return '영겁';
  return '무한';
};

// 랭크별 스타일
const getRankStyle = (rank) => {
  const styles = {
    '언랭': { color: '#9E9E9E', font: 'normal' },
    '초연': { color: '#4CAF50', font: 'normal' },
    '유수': { color: '#2196F3', font: 'bold' },
    '파동': { color: '#9C27B0', font: 'bold' },
    '궤도': { color: '#FF9800', font: 'bold' },
    '영겁': { color: '#F44336', font: 'bold italic' },
    '무한': { color: '#FFD700', font: 'bold italic' }
  };
  return styles[rank] || styles['언랭'];
};

// 입장 비밀번호 확인
app.post('/api/check-password', (req, res) => {
  const { password } = req.body;
  console.log('입장 비밀번호 확인:', password); // 디버깅용
  if (password === '1267') {
    res.json({ success: true });
  } else {
    res.json({ success: false, message: '비밀번호가 틀렸습니다.' });
  }
});

// 회원가입
app.post('/api/register', async (req, res) => {
  try {
    const { username, password, nickname, deviceId } = req.body;
    
    const deviceAccounts = await User.countDocuments({ deviceId });
    if (deviceAccounts >= 2) {
      return res.status(400).json({ message: '이 기기에서는 더 이상 계정을 만들 수 없습니다. (최대 2개)' });
    }
    
    const existingUser = await User.findOne({ username });
    if (existingUser) {
      return res.status(400).json({ message: '이미 존재하는 아이디입니다.' });
    }
    
    const user = new User({ username, password, nickname, deviceId });
    await user.save();
    
    res.json({ success: true, userId: user._id });
  } catch (error) {
    res.status(500).json({ message: '회원가입 실패', error: error.message });
  }
});

// 로그인
app.post('/api/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    const user = await User.findOne({ username, password });
    
    if (!user) {
      return res.status(401).json({ message: '아이디 또는 비밀번호가 틀렸습니다.' });
    }
    
    const rankStyle = getRankStyle(user.rank);
    res.json({ 
      success: true, 
      user: {
        id: user._id,
        username: user.username,
        nickname: user.nickname,
        rank: user.rank,
        rankStyle,
        exp: user.exp,
        cash: user.cash,
        profileImage: user.profileImage,
        isAdmin: user.isAdmin
      }
    });
  } catch (error) {
    res.status(500).json({ message: '로그인 실패', error: error.message });
  }
});

// 게시글 작성
app.post('/api/posts', upload.array('images', 10), async (req, res) => {
  try {
    const { content, authorId, author } = req.body;
    const images = req.files ? req.files.map(file => `/uploads/${file.filename}`) : [];
    
    const post = new Post({
      author,
      authorId,
      content,
      images
    });
    
    await post.save();
    await post.populate('authorId', 'nickname rank profileImage');
    
    const postData = {
      ...post.toObject(),
      rankStyle: getRankStyle(post.authorId.rank)
    };
    
    io.emit('newPost', postData);
    res.json({ success: true, post: postData });
  } catch (error) {
    res.status(500).json({ message: '게시글 작성 실패', error: error.message });
  }
});

// 게시글 목록
app.get('/api/posts', async (req, res) => {
  try {
    const posts = await Post.find()
      .populate('authorId', 'nickname rank profileImage')
      .sort({ createdAt: -1 });
    
    const postsWithStyle = posts.map(post => ({
      ...post.toObject(),
      rankStyle: getRankStyle(post.authorId.rank)
    }));
    
    res.json(postsWithStyle);
  } catch (error) {
    res.status(500).json({ message: '게시글 로드 실패', error: error.message });
  }
});

// 댓글 작성
app.post('/api/posts/:id/comments', async (req, res) => {
  try {
    const { id } = req.params;
    const { content, author, authorId } = req.body;
    
    const post = await Post.findById(id);
    if (!post) {
      return res.status(404).json({ message: '게시글을 찾을 수 없습니다.' });
    }
    
    post.comments.push({ content, author, authorId });
    await post.save();
    await post.populate('authorId', 'nickname rank profileImage');
    
    io.emit('newComment', { postId: id, post: post.toObject() });
    res.json({ success: true, post });
  } catch (error) {
    res.status(500).json({ message: '댓글 작성 실패', error: error.message });
  }
});

// 좋아요
app.post('/api/posts/:id/like', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId } = req.body;
    
    const post = await Post.findById(id);
    if (!post) {
      return res.status(404).json({ message: '게시글을 찾을 수 없습니다.' });
    }
    
    const likedIndex = post.likedBy.indexOf(userId);
    if (likedIndex > -1) {
      post.likedBy.splice(likedIndex, 1);
      post.likes -= 1;
    } else {
      post.likedBy.push(userId);
      post.likes += 1;
    }
    
    await post.save();
    io.emit('postLiked', { postId: id, likes: post.likes });
    res.json({ success: true, likes: post.likes, liked: likedIndex === -1 });
  } catch (error) {
    res.status(500).json({ message: '좋아요 실패', error: error.message });
  }
});

// 관리자 - 게시글 삭제
app.delete('/api/admin/posts/:id', async (req, res) => {
  try {
    const { adminId } = req.body;
    const admin = await User.findById(adminId);
    
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ message: '관리자 권한이 없습니다.' });
    }
    
    await Post.findByIdAndDelete(req.params.id);
    io.emit('postDeleted', { postId: req.params.id });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: '게시글 삭제 실패', error: error.message });
  }
});

// 관리자 - 유저 관리
app.get('/api/admin/users', async (req, res) => {
  try {
    const { adminId } = req.query;
    const admin = await User.findById(adminId);
    
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ message: '관리자 권한이 없습니다.' });
    }
    
    const users = await User.find({ isAdmin: false });
    res.json(users);
  } catch (error) {
    res.status(500).json({ message: '유저 목록 로드 실패', error: error.message });
  }
});

// 관리자 - 유저 삭제
app.delete('/api/admin/users/:id', async (req, res) => {
  try {
    const { adminId } = req.body;
    const admin = await User.findById(adminId);
    
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ message: '관리자 권한이 없습니다.' });
    }
    
    await User.findByIdAndDelete(req.params.id);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ message: '유저 삭제 실패', error: error.message });
  }
});

// 관리자 - 경고 주기
app.post('/api/admin/users/:id/warn', async (req, res) => {
  try {
    const { adminId } = req.body;
    const admin = await User.findById(adminId);
    
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ message: '관리자 권한이 없습니다.' });
    }
    
    const user = await User.findById(req.params.id);
    user.warnings += 1;
    await user.save();
    
    res.json({ success: true, warnings: user.warnings });
  } catch (error) {
    res.status(500).json({ message: '경고 실패', error: error.message });
  }
});

// 관리자 - 캐시 지급
app.post('/api/admin/users/:id/cash', async (req, res) => {
  try {
    const { adminId, amount } = req.body;
    const admin = await User.findById(adminId);
    
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ message: '관리자 권한이 없습니다.' });
    }
    
    const user = await User.findById(req.params.id);
    user.cash += parseInt(amount);
    await user.save();
    
    io.emit('cashUpdated', { userId: user._id, cash: user.cash });
    res.json({ success: true, cash: user.cash });
  } catch (error) {
    res.status(500).json({ message: '캐시 지급 실패', error: error.message });
  }
});

// 선물 목록
app.get('/api/gifts', async (req, res) => {
  try {
    const gifts = await Gift.find();
    res.json(gifts);
  } catch (error) {
    res.status(500).json({ message: '선물 목록 로드 실패', error: error.message });
  }
});

// 관리자 - 선물 등록
app.post('/api/admin/gifts', async (req, res) => {
  try {
    const { adminId, name, icon, price, exp } = req.body;
    const admin = await User.findById(adminId);
    
    if (!admin || !admin.isAdmin) {
      return res.status(403).json({ message: '관리자 권한이 없습니다.' });
    }
    
    const gift = new Gift({ name, icon, price, exp });
    await gift.save();
    
    io.emit('newGift', gift);
    res.json({ success: true, gift });
  } catch (error) {
    res.status(500).json({ message: '선물 등록 실패', error: error.message });
  }
});

// 선물 보내기
app.post('/api/gifts/send', async (req, res) => {
  try {
    const { fromUserId, toUserId, giftId } = req.body;
    
    const sender = await User.findById(fromUserId);
    const receiver = await User.findById(toUserId);
    const gift = await Gift.findById(giftId);
    
    if (!sender || !receiver || !gift) {
      return res.status(404).json({ message: '정보를 찾을 수 없습니다.' });
    }
    
    if (sender.cash < gift.price) {
      return res.status(400).json({ message: '캐시가 부족합니다.' });
    }
    
    sender.cash -= gift.price;
    receiver.exp += gift.exp;
    receiver.rank = calculateRank(receiver.exp);
    
    await sender.save();
    await receiver.save();
    
    io.emit('giftSent', { 
      receiverId: receiver._id, 
      gift: gift.name,
      exp: gift.exp,
      newRank: receiver.rank 
    });
    
    res.json({ success: true, senderCash: sender.cash, receiverExp: receiver.exp, receiverRank: receiver.rank });
  } catch (error) {
    res.status(500).json({ message: '선물 보내기 실패', error: error.message });
  }
});

// 프로필 이미지 업데이트
app.post('/api/users/:id/profile-image', upload.single('image'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    user.profileImage = `/uploads/${req.file.filename}`;
    await user.save();
    
    res.json({ success: true, profileImage: user.profileImage });
  } catch (error) {
    res.status(500).json({ message: '프로필 이미지 업데이트 실패', error: error.message });
  }
});

// Socket.IO 연결
io.on('connection', (socket) => {
  console.log('✅ 새로운 사용자 연결:', socket.id);
  
  socket.on('disconnect', () => {
    console.log('❌ 사용자 연결 해제:', socket.id);
  });
});

const PORT = process.env.PORT || 5000;

server.listen(PORT, '0.0.0.0', () => {
  const interfaces = os.networkInterfaces();
  let localIP = 'localhost';
  
  // 자동으로 IP 주소 찾기
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        localIP = iface.address;
        break;
      }
    }
  }
  
  console.log('\n');
  console.log('╔════════════════════════════════════════╗');
  console.log('║   🚀 YBLGA 서버가 시작되었습니다!   ║');
  console.log('╚════════════════════════════════════════╝');
  console.log('');
  console.log(`📍 로컬 접속:  http://localhost:${PORT}`);
  console.log(`🌐 외부 접속:  http://${localIP}:${PORT}`);
  console.log('');
});