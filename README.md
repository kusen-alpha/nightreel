# 夜映 (Nocturne)

一个只属于你的私人放映厅：把照片与影像收进片单，用瀑布流与灯箱的方式重新放映。

## 功能特性

- **密码保护登录** - 密码哈希存储，登录失败限流，支持无操作自动锁定
- **多图库管理** - 创建、编辑、删除图库；删除时可选择保留文件到「未分类」
- **两级分类** - 分类树最多两级，片单必须归到二级分类，可按分类递归筛选图库
- **客户端媒体处理** - 上传前在浏览器压缩图片、生成缩略图、截取视频首帧封面
- **真实比例瀑布流** - 按实际宽高比分配列高，游标分页 + 滚动加载
- **灯箱浏览** - 键盘方向键、触摸滑动、全屏、幻灯片、视频连播、设封面、下载
- **批量上传** - 拖拽或粘贴上传，最多 3 个并发，带真实进度
- **隐私遮挡** - 一键模糊缩略图，图库列表与详情页均可切换
- **本地存储** - SQLite（sql.js）数据库，无云端同步

## 技术栈

### 前端
- React 18
- TypeScript
- Tailwind CSS
- Zustand (状态管理)
- React Router

### 后端
- Express.js
- SQLite (sql.js)
- Multer (文件上传)
- JWT (认证)

## 项目结构

```
tk/
├── server/
│   ├── index.js           # 启动入口（监听端口、优雅退出）
│   ├── app.js             # Express 应用组装
│   ├── config.js          # 运行期目录、端口、密钥等配置
│   ├── db/                # 数据库连接、表结构、各领域数据访问
│   │   ├── connection.js  # sql.js 初始化、事务、落盘
│   │   ├── mappers.js     # 行映射与游标
│   │   ├── users.js
│   │   ├── categories.js
│   │   ├── galleries.js
│   │   ├── media.js
│   │   └── settings.js
│   ├── routes/            # 按领域拆分的 HTTP 路由
│   │   ├── auth.js
│   │   ├── categories.js
│   │   ├── galleries.js
│   │   ├── media.js
│   │   ├── settings.js
│   │   └── upload.js
│   ├── middleware/        # 认证、gzip、安全头、登录限流、错误处理
│   └── lib/               # 上传落盘、文件删除、分类规则等纯逻辑
├── src/
│   ├── pages/
│   │   ├── GalleryDetail.tsx  # 片单详情页
│   │   ├── GalleryList.tsx    # 片单列表页
│   │   ├── Favorites.tsx      # 我的收藏
│   │   ├── Login.tsx          # 登录页
│   │   └── Settings.tsx       # 设置页
│   ├── ui/               # 通用组件（Modal/Confirm/Toast/Icon 等）
│   ├── hooks/            # useMasonryColumns、useIdleLock
│   ├── services/
│   │   └── api.ts         # API 服务
│   ├── store/
│   │   └── appStore.ts    # 登录态与设置
│   ├── utils/            # 媒体处理与格式化
│   ├── types/
│   │   └── index.ts       # 类型定义
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── storage/              # 运行期数据（不进 Git）
│   ├── data/gallery.db   # SQLite 数据库
│   └── uploads/          # images / videos / thumbs
├── scripts/              # Windows 启动脚本
├── tests/                # 单元测试
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

> `storage/` 已在 `.gitignore` 中忽略；也可用 `GALLERY_STORAGE_DIR`、
> `GALLERY_DATA_DIR`、`GALLERY_UPLOAD_DIR` 指向外部磁盘或容器卷。

## 安装部署

### 环境要求

- Node.js >= 18.0.0
- npm >= 9.0.0

### 本地开发

1. **克隆项目**
   ```bash
   git clone <repository-url>
   cd tk
   ```

2. **安装依赖**
   ```bash
   npm install
   ```

3. **启动开发服务器**
   ```bash
   npm run start
   ```
   
   或者分别启动前后端：
   ```bash
   # 终端1 - 启动后端
   npm run server
   
   # 终端2 - 启动前端
   npm run dev
   ```

4. **访问应用**
   
   打开浏览器访问 http://localhost:5173

5. **默认登录密码**
   ```
   密码: admin
   ```

### 生产部署

1. **构建前端**
   ```bash
   npm run build
   ```
   
   构建完成后会生成 `dist` 目录，包含前端静态文件。

2. **启动服务器**
   ```bash
   npm run server
   ```
   
   服务器会自动检测 `dist` 目录并托管静态文件，访问 http://localhost:3001 即可使用。

3. **（可选）使用 Nginx 反向代理**

   如果需要更好的性能，可以使用 Nginx 反向代理：

   Nginx 配置示例：
   ```nginx
   server {
       listen 80;
       server_name your-domain.com;

       # 前端静态文件
       location / {
           root /path/to/tk/dist;
           try_files $uri $uri/ /index.html;
       }

       # API 代理
       location /api {
           proxy_pass http://localhost:3001;
           proxy_http_version 1.1;
           proxy_set_header Upgrade $http_upgrade;
           proxy_set_header Connection 'upgrade';
           proxy_set_header Host $host;
           proxy_cache_bypass $http_upgrade;
       }

       # 上传文件代理
       location /uploads {
           proxy_pass http://localhost:3001;
       }
   }
   ```

4. **使用 PM2 管理进程**
   ```bash
   npm install -g pm2
   pm2 start server/index.js --name "nocturne"
   pm2 save
   pm2 startup
   ```

### Docker 部署

1. **创建 Dockerfile**
   ```dockerfile
   FROM node:18-alpine
   
   WORKDIR /app
   
   COPY package*.json ./
   RUN npm install --production
   
   COPY . .
   RUN npm run build
   
   EXPOSE 3001
   
   CMD ["npm", "run", "server"]
   ```

2. **构建并运行**
   ```bash
   docker build -t nocturne .
   docker run -d -p 3001:3001 -v $(pwd)/storage:/app/storage nocturne
   ```

## 配置说明

### 环境变量

可以创建 `.env` 文件配置以下变量：

```
PORT=3001
JWT_SECRET=your-secret-key-change-in-production
CORS_ORIGIN=http://localhost:5173   # 可选，前后端分离部署时填写
GALLERY_STORAGE_DIR=/data/gallery   # 可选，统一指定运行期数据目录
GALLERY_DATA_DIR=/data/gallery/db   # 可选，单独指定数据库目录
GALLERY_UPLOAD_DIR=/data/gallery/uploads # 可选，单独指定上传目录
GALLERY_UPLOAD_SUFFIX=.yy           # 可选，上传文件追加的伪装后缀，留空则关闭
MEDIA_KEY=base64-or-hex-32-bytes    # 可选，媒体加密主密钥；不填则自动生成 storage/data/media.key
```

### 数据存储

- **数据库文件**: `storage/data/gallery.db`
- **原始媒体**: `storage/uploads/images/`、`storage/uploads/videos/`
- **缩略图与视频封面**: `storage/uploads/thumbs/`
- **媒体密钥**: `storage/data/media.key`（32 字节唯一密钥；未配置 `MEDIA_KEY` 时自动生成）

上传文件默认追加 `.yy` 后缀，并使用 **1MB 分块 AES-256-GCM** 加密（`NOCT1` 文件头）。即使被改名为 `.png` / `.mp4`，其他软件也无法识别或播放；本系统通过登录鉴权后的解密路由按 Range 流式输出，拖进度条与悬浮预览保持正常。

- 历史明文文件可执行 `node scripts/encrypt-media.mjs --apply` 就地加密（先跑不带 `--apply` 的 dry-run，执行前停止服务）。
- **在「设置 → 媒体加密」里可以更换密钥**：输入当前登录密码后自动生成（或手动输入）新密钥。流程是**先生成新密钥文件 `storage/data/media.key.new`，再逐个用旧密钥解密、新密钥重写，全部完成后才用新密钥替换旧密钥**——旧密钥随之被删除并失效。
- 中途中断（关服务、断电）不会损坏文件：`media.key.new` 会保留，下次打开系统会**强制进入密钥页继续**剩余文件（已转换的文件自动跳过），完成后才真正换钥；有文件失败时同样保留待续状态，修好后再继续即可。
- **必须同时备份 `storage/uploads/` 与 `storage/data/media.key`（或 `MEDIA_KEY`）**，密钥丢失后媒体无法恢复。

`storage/` 不会进入 Git；建议定期备份整个 `storage/` 目录。

## API 接口

### 认证
- `POST /api/login` - 登录（连续失败会临时限流）
- `POST /api/verify-token` - 验证 Token
- `POST /api/logout` - 退出
- `POST /api/change-password` - 修改密码（新密码至少 8 位）

### 媒体密钥
- `GET /api/media-key` - 密钥来源、指纹、是否有未完成的更换、加密文件统计与任务状态
- `GET /api/media-key/rotate` - 更换进度（文件数、字节数、当前文件、失败列表、`pending`）
- `POST /api/media-key/rotate` - 生成新密钥文件并开始更换（需当前登录密码；`generate: true` 或传入 `key`）
- `POST /api/media-key/rotate/resume` - 继续上次被中断的更换（新密钥文件已存在，无需再次输入密码）

### 分类
- `GET /api/categories` - 获取分类列表
- `POST /api/categories` - 创建分类
- `PUT /api/categories/:id` - 更新分类
- `DELETE /api/categories/:id` - 删除分类

### 图库
- `GET /api/galleries?category_id=&search=&sort=` - 图库列表（分类含子分类）
- `POST /api/galleries` - 创建图库
- `GET /api/galleries/:id?limit=&cursor=` - 图库详情与首页媒体
- `PUT /api/galleries/:id` - 更新图库
- `DELETE /api/galleries/:id?deleteFiles=true|false` - 删除图库（`false` 时媒体归入未分类）

### 媒体
- `POST /api/upload` - 上传单个文件（`file` + 可选 `thumb`、`width`、`height`、`duration`）
- `POST /api/galleries/:id/media/batch` - 批量入库（`{ items: [...] }`）
- `POST /api/galleries/:id/media` - 添加单条媒体
- `GET /api/galleries/:id/media?limit=&cursor=` - 游标分页
- `DELETE /api/media/:id` - 删除媒体（自动修正封面）
- `GET /api/media/uncategorized` - 获取未分类媒体
- `GET /api/media/uncategorized/count` - 未分类数量

### 设置
- `GET /api/settings` - 获取设置
- `PUT /api/settings` - 更新设置（整体 patch，或 `{ key, value }`）

## 常见问题

### 1. 忘记密码怎么办？

数据库存储在 `storage/data/gallery.db`，可以删除该文件重置数据（会丢失所有数据）。

### 2. 如何修改密码？

登录后进入设置页面，在用户设置中修改密码。

### 3. 上传文件大小限制？

默认限制为 5GB，可在 `server/lib/upload.js` 中修改 `limits.fileSize` 配置。

### 4. 支持哪些文件格式？

- 图片: JPEG, PNG, GIF, WebP（GIF 保留动画，不重新编码）
- 视频: MP4, WebM, OGG, MOV

### 5. 缩略图与视频封面是怎么来的？

全部在浏览器端生成：图片按长边 2560 压缩为 WebP（失败回退 JPEG），同时生成 480px 缩略图；
视频通过 `<video>` 取 10% 处首帧作为封面。服务端只负责落盘与登记，因此不依赖 sharp / ffmpeg。

### 6. 自动锁定怎么用？

设置页可开启「无操作自动锁定」，到时间后自动退回登录页并关闭隐私遮挡。

## 许可证

MIT License

## 贡献

欢迎提交 Issue 和 Pull Request！
