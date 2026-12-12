import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
function attachApiProxyErrorHandler(proxy) {
    proxy.on('error', function (_err, _req, res) {
        var _a;
        if (res && typeof res.writeHead === 'function' && !res.headersSent) {
            res.writeHead(503, { 'Content-Type': 'application/json' });
            (_a = res.end) === null || _a === void 0 ? void 0 : _a.call(res, JSON.stringify({
                success: false,
                data: null,
                error: {
                    code: 'BACKEND_UNAVAILABLE',
                    message: 'The authentication server is temporarily unavailable. Please try again.',
                },
            }));
        }
    });
}
export default defineConfig(function (_a) {
    var mode = _a.mode;
    var env = loadEnv(mode, process.cwd(), '');
    var port = Number(env.VITE_PORT || process.env.PORT || (mode === 'test' ? 5174 : 5173));
    var isTest = mode === 'test' || port === 5174;
    var backendTarget = isTest
        ? (env.VITE_BACKEND_ORIGIN || 'http://localhost:4001')
        : (env.VITE_BACKEND_ORIGIN || process.env.BACKEND_ORIGIN || 'http://localhost:4000');
    return {
        plugins: [react()],
        server: {
            host: '0.0.0.0',
            port: port,
            proxy: {
                '/api': {
                    target: backendTarget,
                    changeOrigin: true,
                    configure: attachApiProxyErrorHandler,
                },
                '/uploads': {
                    target: backendTarget,
                    changeOrigin: true,
                },
            },
        },
        preview: {
            port: port,
            proxy: {
                '/api': {
                    target: backendTarget,
                    changeOrigin: true,
                    configure: attachApiProxyErrorHandler,
                },
                '/uploads': {
                    target: backendTarget,
                    changeOrigin: true,
                },
            },
        },
        build: {
            rollupOptions: {
                output: {
                    manualChunks: {
                        'vendor-react': ['react', 'react-dom', 'react-router-dom'],
                        'vendor-charts': ['recharts'],
                        'vendor-motion': ['framer-motion'],
                        'vendor-utils': ['@tanstack/react-query', 'zustand', 'axios', 'pusher-js', 'lucide-react'],
                    },
                },
            },
        },
    };
});
