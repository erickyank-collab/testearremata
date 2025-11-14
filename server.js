import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import session from 'express-session';
import SQLiteStore from 'connect-sqlite3';
import bcrypt from 'bcrypt';
import { open } from 'sqlite';
import multer from 'multer';
import sqlite3 from 'sqlite3';
import ViabilityCalculator from './ViabilityCalculator.js';

const app = express();
const PORT = process.env.PORT || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// --- Conexão com o Banco de Dados ---
const db = await open({
  filename: path.join(__dirname, './db/database.sqlite'),
  driver: sqlite3.Database
});

// --- Middlewares ---
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// --- Configuração do Multer para Upload de Arquivos ---
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, 'public/uploads/'); // Garanta que a pasta 'public/uploads' exista
    },
    filename: function (req, file, cb) {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, req.session.userId + '-' + uniqueSuffix + path.extname(file.originalname));
    }
});

const upload = multer({ storage: storage });

// --- Configuração da Sessão ---
const SQLiteStoreSession = SQLiteStore(session);
app.use(session({
    store: new SQLiteStoreSession({
        db: 'database.sqlite',
        dir: path.join(__dirname, 'db'),
        table: 'sessions'
    }),
    secret: process.env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 } // 1 semana
}));

// --- Configuração do Template Engine ---
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// --- Middleware de Autenticação ---
const isAuthenticated = (req, res, next) => {
    if (req.session.userId) {
        return next();
    }
    res.redirect('/login');
};

// --- Rotas ---

// Rota de Login
app.get('/login', (req, res) => {
    res.render('login', { error: null });
});

app.post('/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        const user = await db.get('SELECT * FROM users WHERE username = ?', [username]);
        if (user && await bcrypt.compare(password, user.password)) {
            req.session.userId = user.id;
            req.session.username = user.username;
            req.session.profile_pic_url = user.profile_pic_url; // Salva a foto na sessão
            res.redirect('/');
        } else {
            res.render('login', { error: 'Usuário ou senha inválidos.' });
        }
    } catch (error) {
        console.error('Erro no login:', error);
        res.render('login', { error: 'Ocorreu um erro no servidor.' });
    }
});

// Rota de Logout
app.post('/logout', (req, res) => {
    req.session.destroy((err) => {
        if (err) {
            return res.redirect('/');
        }
        res.clearCookie('connect.sid');
        res.redirect('/login');
    });
});

// Rota principal da aplicação (protegida)
app.get('/', isAuthenticated, (req, res) => {
    res.render('index', {
        username: req.session.username, // Placeholder
        email: 'Acesso de Lead', // TODO: Substituir por email real se disponível
        profile_pic_url: req.session.profile_pic_url
    });
});

// Rota para a página de perfil
app.get('/perfil', isAuthenticated, async (req, res) => {
    try {
        const user = await db.get('SELECT id, username, profile_pic_url FROM users WHERE id = ?', [req.session.userId]);
        res.render('perfil', { user: user, success: req.query.success, error: req.query.error });
    } catch (error) {
        console.error('Erro ao carregar perfil:', error);
        res.status(500).send("Erro ao carregar a página de perfil.");
    }
});

// Rota para atualizar a foto do perfil
app.post('/perfil/update-photo', isAuthenticated, upload.single('profilePhoto'), async (req, res) => {
    // Adiciona uma verificação para o caso de nenhum arquivo ser enviado
    if (!req.file) {
        return res.redirect('/perfil?error=photo');
    }

    const profilePhotoUrl = `/uploads/${req.file.filename}`;
    await db.run('UPDATE users SET profile_pic_url = ? WHERE id = ?', [profilePhotoUrl, req.session.userId]);
    req.session.profile_pic_url = profilePhotoUrl; // Atualiza a foto na sessão
    res.redirect('/perfil?success=photo');
});

// Rota para atualizar informações do perfil (nome)
app.post('/perfil/update-info', isAuthenticated, async (req, res) => {
    try {
        const { username } = req.body;
        await db.run('UPDATE users SET username = ? WHERE id = ?', [username, req.session.userId]);
        req.session.username = username; // Atualiza o nome na sessão
        res.redirect('/perfil?success=info');
    } catch (error) {
        console.error('Erro ao atualizar informações do perfil:', error);
        res.redirect('/perfil?error=server');
    }
});

// Rota para atualizar a senha
app.post('/perfil/update-password', isAuthenticated, async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const user = await db.get('SELECT * FROM users WHERE id = ?', [req.session.userId]);

    // Validação de backend
    if (!newPassword || newPassword.length < 4) {
        return res.redirect('/perfil?error=new_password_length');
    }

    try {
        const isMatch = await bcrypt.compare(currentPassword, user.password);
        if (!isMatch) {
            return res.redirect('/perfil?error=password');
        }

        const hashedNewPassword = await bcrypt.hash(newPassword, 10);
        await db.run('UPDATE users SET password = ? WHERE id = ?', [hashedNewPassword, req.session.userId]);

        res.redirect('/perfil?success=password');
    } catch (error) {
        console.error('Erro ao atualizar senha:', error);
        res.redirect('/perfil?error=server');
    }
});

// Rota para o Histórico de Arremates
app.get('/historico', isAuthenticated, async (req, res) => {
    try {
        const arremates = await db.all('SELECT *, printf("R$ %.2f", valor_arremate) as valor_formatado FROM arremates WHERE user_id = ? ORDER BY data_arremate DESC', [req.session.userId]); // Pass username and email for partials
        res.render('historico', { arremates: arremates, username: req.session.username, email: 'Acesso de Lead', profile_pic_url: req.session.profile_pic_url });
    } catch (error) {
        console.error('Erro ao buscar histórico:', error);
        res.status(500).send("Erro ao carregar o histórico.");
    }
});

// Rota para adicionar um novo arremate
app.post('/historico/add', isAuthenticated, async (req, res) => {
    const { descricao_imovel, endereco, data_arremate, valor_arremate, leiloeiro, edital } = req.body;
    try {
        await db.run(
            'INSERT INTO arremates (user_id, descricao_imovel, endereco, data_arremate, valor_arremate, leiloeiro, edital) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [req.session.userId, descricao_imovel, endereco, data_arremate, valor_arremate, leiloeiro, edital]
        );
        res.redirect('/historico');
    } catch (error) {
        console.error('Erro ao adicionar arremate:', error);
        res.status(500).send("Erro ao salvar o arremate.");
    }
});

// Rota para exibir o formulário de edição de um arremate
app.get('/historico/edit/:id', isAuthenticated, async (req, res) => {
    try {
        const arremate = await db.get('SELECT * FROM arremates WHERE id = ? AND user_id = ?', [req.params.id, req.session.userId]);
        if (!arremate) {
            return res.status(404).send("Arremate não encontrado ou não pertence a você.");
        }
        // Passando o objeto 'user' completo para consistência
        const user = {
            username: req.session.username,
            profile_pic_url: req.session.profile_pic_url
        };
        res.render('editar-arremate', { arremate: arremate, user: user });
    } catch (error) {
        console.error('Erro ao carregar arremate para edição:', error);
        res.status(500).send("Erro ao carregar a página de edição.");
    }
});

// Rota para processar a edição de um arremate
app.post('/historico/edit/:id', isAuthenticated, async (req, res) => {
    const { descricao_imovel, endereco, data_arremate, valor_arremate, leiloeiro, edital } = req.body;
    try {
        await db.run(
            'UPDATE arremates SET descricao_imovel = ?, endereco = ?, data_arremate = ?, valor_arremate = ?, leiloeiro = ?, edital = ? WHERE id = ? AND user_id = ?',
            [descricao_imovel, endereco, data_arremate, valor_arremate, leiloeiro, edital, req.params.id, req.session.userId]
        );
        res.redirect('/historico');
    } catch (error) {
        console.error('Erro ao editar arremate:', error);
        res.status(500).send("Erro ao salvar as alterações.");
    }
});

// Rota para gerar o relatório
app.get('/historico/relatorio', isAuthenticated, async (req, res) => {
    try {
        const arremates = await db.all('SELECT *, printf("R$ %.2f", valor_arremate) as valor_formatado FROM arremates WHERE user_id = ? ORDER BY data_arremate ASC', [req.session.userId]);
        const user = await db.get('SELECT username FROM users WHERE id = ?', [req.session.userId]);
        res.render('relatorio', { arremates: arremates, user: user, dataGeracao: new Date().toLocaleDateString('pt-BR') });
    } catch (error) {
        console.error('Erro ao gerar relatório:', error);
        res.status(500).send("Erro ao gerar o relatório.");
    }
});

// Rota para a Calculadora de Viabilidade
app.get('/calculadora', isAuthenticated, (req, res) => {
    res.render('calculadora', {
        user: {
            username: req.session.username,
            profile_pic_url: req.session.profile_pic_url
        },
        results: null // Nenhum resultado no carregamento inicial
    });
});

app.post('/calculadora', isAuthenticated, (req, res) => {
    const calculator = new ViabilityCalculator();

    // Converte todos os valores do formulário de string para número
    const inputData = Object.fromEntries(
        Object.entries(req.body).map(([key, value]) => [key, parseFloat(value) || 0])
    );

    // A alíquota vem como porcentagem (ex: 15), precisa ser convertida para decimal (ex: 0.15)
    if (inputData.aliquotaIRGC) {
        inputData.aliquotaIRGC = inputData.aliquotaIRGC / 100;
    }

    const results = calculator.calculateViability(inputData);

    res.render('calculadora', {
        user: {
            username: req.session.username,
            profile_pic_url: req.session.profile_pic_url
        },
        results: results, // Passa os resultados para a view
        inputData: inputData // Passa os dados de entrada de volta para preencher o formulário
    });
});

// Função para inicializar o banco de dados
async function initializeDatabase() {
    await db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            profile_pic_url TEXT
        )
    `);
    await db.exec(`
        CREATE TABLE IF NOT EXISTS arremates (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            descricao_imovel TEXT NOT NULL,
            endereco TEXT,
            data_arremate DATE NOT NULL,
            valor_arremate REAL NOT NULL,
            leiloeiro TEXT,
            edital TEXT,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
    `);

    // Adiciona a coluna profile_pic_url se ela não existir (para migração)
    try {
        const columns = await db.all("PRAGMA table_info(users)");
        if (!columns.some(col => col.name === 'profile_pic_url')) {
            await db.exec('ALTER TABLE users ADD COLUMN profile_pic_url TEXT');
            console.log('Coluna "profile_pic_url" adicionada à tabela de usuários.');
        }
    } catch (e) { /* Ignora o erro se a coluna já existir */ }

    const user = await db.get("SELECT * FROM users WHERE username = 'Yan'");
    if (!user) {
        const hashedPassword = await bcrypt.hash('3515', 10);
        await db.run('INSERT INTO users (username, password) VALUES (?, ?)', ['Yan', hashedPassword]);
        console.log('Usuário "Yan" criado com a senha "3515".');
    }
}

// --- Inicialização do Servidor ---
(async () => {
    await initializeDatabase();
    app.listen(PORT, () => {
        console.log(`Servidor rodando em http://localhost:${PORT}`);
    });
})();