# 私密图库 (Private Gallery)

一个安全、私密的图片和视频管理应用，支持创建多个图库，瀑布流展示媒体内容。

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
├── data/
│   └── gallery.db        # SQLite 数据库
├── server/
│   ├── database-sqlite.js # 数据库模块
│   └── index.js          # Express 服务器
├── src/
│   ├── pages/
│   │   ├── GalleryDetail.tsx  # 图库详情页
│   │   ├── GalleryList.tsx    # 图库列表页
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
├── uploads/
│   ├── images/            # 图片存储
│   ├── videos/            # 视频存储
│   └── thumbs/            # 缩略图与视频封面
├── package.json
├── tailwind.config.js
├── tsconfig.json
└── vite.config.ts
```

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
   pm2 start server/index.js --name "private-gallery"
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
   docker build -t private-gallery .
   docker run -d -p 3001:3001 -v $(pwd)/data:/app/data -v $(pwd)/uploads:/app/uploads private-gallery
   ```

## 配置说明

### 环境变量

可以创建 `.env` 文件配置以下变量：

```
PORT=3001
JWT_SECRET=your-secret-key-change-in-production
CORS_ORIGIN=http://localhost:5173   # 可选，前后端分离部署时填写
```

### 数据存储

- **数据库文件**: `data/gallery.db`
- **原始媒体**: `uploads/images/`、`uploads/videos/`
- **缩略图与视频封面**: `uploads/thumbs/`

建议定期备份 `data/` 与 `uploads/` 两个目录。

## API 接口

### 认证
- `POST /api/login` - 登录（连续失败会临时限流）
- `POST /api/verify-token` - 验证 Token
- `POST /api/logout` - 退出
- `POST /api/change-password` - 修改密码（新密码至少 8 位）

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

数据库存储在 `data/gallery.db`，可以删除该文件重置数据（会丢失所有数据）。

### 2. 如何修改密码？

登录后进入设置页面，在用户设置中修改密码。

### 3. 上传文件大小限制？

默认限制为 5GB，可在 `server/index.js` 中修改 `limits.fileSize` 配置。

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
