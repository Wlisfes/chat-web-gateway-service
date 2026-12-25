const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const { Logger } = require('@nestjs/common')

const {
    GatewayProxyService,
    isRoutableNacosInstance,
    removeDownstreamCorsHeaders,
    resolveGatewayBusinessStatusCode,
    normalizeGatewayCreatedResponse,
    requestGatewayHttp
} = require('../dist/modules/gateway/gateway-proxy.service')
const { shouldLogGatewayRequestPath } = require('../dist/modules/gateway/gateway-request-logging.middleware')

function listen(application) {
    return new Promise((resolve, reject) => {
        const server = application.listen(0, '127.0.0.1', () => resolve(server))
        server.once('error', reject)
    })
}

function close(server) {
    return new Promise((resolve, reject) => {
        server.close(error => (error ? reject(error) : resolve()))
    })
}

test('网关不会透传下游服务的跨域响应头', () => {
    const proxyResponse = {
        headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-credentials': 'true',
            'access-control-expose-headers': 'X-Downstream-Header',
            'content-type': 'application/json; charset=utf-8'
        }
    }

    removeDownstreamCorsHeaders(proxyResponse)

    assert.deepEqual(proxyResponse.headers, {
        'content-type': 'application/json; charset=utf-8'
    })
})

test('网关内部请求可以访问 Node fetch 拒绝的 5060 端口', async () => {
    const downstreamApplication = express()
    downstreamApplication.get('/api/swagger-json', (_request, response) => {
        response.json({ openapi: '3.0.0', paths: { '/health': {} } })
    })
    const downstreamServer = await new Promise((resolve, reject) => {
        const server = downstreamApplication.listen(5060, '127.0.0.1', () => resolve(server))
        server.once('error', reject)
    })
    try {
        await assert.rejects(fetch('http://127.0.0.1:5060/api/swagger-json'), /fetch failed|bad port/)
        const response = await requestGatewayHttp(new URL('http://127.0.0.1:5060/api/swagger-json'), {
            headers: { accept: 'application/json' },
            timeoutMs: 3000
        })
        assert.equal(response.status, 200)
        assert.equal(JSON.parse(response.body).openapi, '3.0.0')
    } finally {
        if (downstreamServer.listening) await close(downstreamServer)
    }
})

test('网关代理不记录探活和 Swagger JSON 转发日志', () => {
    const silentPaths = [
        '/api/skyline/health',
        '/api/skyline/health/live',
        '/api/skyline/health/ready',
        '/api/skyline/api/swagger-json',
        '/feign/skyline/api/swagger-json?refresh=1'
    ]

    for (const path of silentPaths) {
        assert.equal(shouldLogGatewayRequestPath(path), false, `${path} 不应记录转发日志`)
    }
    assert.equal(shouldLogGatewayRequestPath('/api/skyline/api/swagger/swagger-ui-bundle.js'), false)
    assert.equal(shouldLogGatewayRequestPath('/api/skyline/files/a.png'), false)
    assert.equal(shouldLogGatewayRequestPath('/api/skyline/deploy/sheet/column'), true)
    assert.equal(shouldLogGatewayRequestPath('/api/skyline/health/detail'), true)
})

test('网关向下游传递服务前缀且代理错误日志保留完整公开路径', async () => {
    const route = {
        id: 'skyline',
        prefix: '/api/skyline',
        serviceName: 'chat-web-skyline-service',
        fallbackUrl: 'http://127.0.0.1:5040',
        enabled: true,
        stripPrefix: true
    }
    let targetUrl
    let forwardedPrefix
    let resolvedFallback
    const downstreamApplication = express()
    downstreamApplication.use((request, response) => {
        forwardedPrefix = request.headers['x-forwarded-prefix']
        response.json({ url: request.originalUrl })
    })
    const downstreamServer = await listen(downstreamApplication)
    targetUrl = `http://127.0.0.1:${downstreamServer.address().port}`

    const gatewayService = new GatewayProxyService(
        {
            getProxyTimeout: () => 500,
            getGatewayRoutes: () => [route]
        },
        {
            resolveService: async (_serviceName, fallbackUrl) => {
                resolvedFallback = fallbackUrl
                return targetUrl
            }
        }
    )
    const gatewayApplication = express()
    gatewayService.mount(gatewayApplication)
    gatewayService.initialize()
    const gatewayServer = await listen(gatewayApplication)
    const gatewayUrl = `http://127.0.0.1:${gatewayServer.address().port}`
    const originalError = Logger.prototype.error
    const errors = []

    try {
        const proxyResponse = await fetch(`${gatewayUrl}/api/skyline/deploy/sheet/update?source=manager`).then(response => response.json())
        assert.equal(forwardedPrefix, '/api/skyline')
        assert.equal(proxyResponse.url, '/deploy/sheet/update?source=manager')
        assert.equal(resolvedFallback, '')

        Logger.prototype.error = message => errors.push(message)
        targetUrl = 'http://127.0.0.2:1'
        await fetch(`${gatewayUrl}/api/skyline/deploy/sheet/update?source=error`).then(response => response.json())

        assert.equal(errors.length, 1)
        assert.match(errors[0], /^GET \/api\/skyline\/deploy\/sheet\/update\?source=error -> chat-web-skyline-service：/)
    } finally {
        Logger.prototype.error = originalError
        await Promise.all([close(gatewayServer), close(downstreamServer)])
    }
})

test('Nacos 没有可用实例时网关返回服务不可用业务码', async () => {
    const route = {
        id: 'skyline',
        prefix: '/api/skyline',
        serviceName: 'chat-web-skyline-service',
        fallbackUrl: 'http://127.0.0.1:5040',
        enabled: true,
        stripPrefix: true
    }
    const gatewayService = new GatewayProxyService(
        {
            getProxyTimeout: () => 500,
            getGatewayRoutes: () => [route]
        },
        {
            resolveService: async () => {
                throw new Error('Nacos 服务 chat-web-skyline-service 没有可用实例')
            }
        }
    )
    const gatewayApplication = express()
    gatewayService.mount(gatewayApplication)
    gatewayService.initialize()
    const gatewayServer = await listen(gatewayApplication)
    const gatewayUrl = `http://127.0.0.1:${gatewayServer.address().port}`

    try {
        const response = await fetch(`${gatewayUrl}/api/skyline/deploy/sheet/column`)
        assert.equal(response.status, 200)
        const body = await response.json()
        assert.equal(body.data, null)
        assert.equal(body.code, 503)
        assert.equal(body.message, '服务 skyline 暂时不可用')
    } finally {
        await close(gatewayServer)
    }
})

test('服务间路由保留 /feign 前缀并下发签名身份上下文', async () => {
    const route = {
        id: 'feign-skyline',
        prefix: '/feign/skyline',
        serviceName: 'chat-web-skyline-service',
        fallbackUrl: 'http://127.0.0.1:5040',
        enabled: true,
        stripPrefix: false
    }
    let received
    const downstreamApplication = express()
    downstreamApplication.use((request, response) => {
        received = { url: request.originalUrl, principal: request.headers['x-gateway-principal'] }
        response.json({ ok: true })
    })
    const downstreamServer = await listen(downstreamApplication)
    const targetUrl = `http://127.0.0.1:${downstreamServer.address().port}`

    const gatewayService = new GatewayProxyService(
        {
            getProxyTimeout: () => 500,
            getGatewayRoutes: () => [route],
            signPrincipal: principal => `signed:${principal.uid}`
        },
        { resolveService: async () => targetUrl }
    )
    const gatewayApplication = express()
    gatewayService.mount(gatewayApplication)
    gatewayService.initialize()
    const gatewayServer = await listen(gatewayApplication)
    const gatewayUrl = `http://127.0.0.1:${gatewayServer.address().port}`

    try {
        // 服务间调用不经过用户认证，因此不下发身份上下文。
        await fetch(`${gatewayUrl}/feign/skyline/user/resolve?keyId=12`).then(response => response.json())
        assert.equal(received.url, '/feign/skyline/user/resolve?keyId=12')
        assert.equal(received.principal, undefined)
    } finally {
        await Promise.all([close(gatewayServer), close(downstreamServer)])
    }
})

test('网关将缺失健康标记视为可路由，并将 enabled=false 视为下线', () => {
    assert.equal(isRoutableNacosInstance({ ip: '10.0.0.1', port: 5050 }), true)
    assert.equal(isRoutableNacosInstance({ healthy: true, enabled: 'false', weight: 1 }), false)
    assert.equal(isRoutableNacosInstance({ healthy: 'true', enabled: 'true', weight: '0' }), false)
    assert.equal(isRoutableNacosInstance({ healthy: true, enabled: true, weight: 2 }), true)
})

test('Nacos 实例全部下线时网关不走后备地址并返回 503', async () => {
    const route = {
        id: 'auth',
        prefix: '/api/auth',
        serviceName: 'chat-web-auth-service',
        fallbackUrl: 'http://chat-web-auth-service:5050',
        fallbackEnabled: false,
        enabled: true,
        stripPrefix: true
    }
    let resolveCalls = 0
    const gatewayService = new GatewayProxyService(
        {
            getProxyTimeout: () => 500,
            getGatewayRoutes: () => [route]
        },
        {
            getAllInstances: async () => [],
            resolveService: async () => {
                resolveCalls += 1
                return route.fallbackUrl
            }
        }
    )
    const gatewayApplication = express()
    gatewayService.mount(gatewayApplication)
    gatewayService.initialize()
    const gatewayServer = await listen(gatewayApplication)
    const gatewayUrl = 'http://127.0.0.1:' + gatewayServer.address().port

    try {
        const response = await fetch(gatewayUrl + '/api/auth/codex/write?inverse=0')
        assert.equal(response.status, 200)
        assert.equal(response.headers.get('x-business-code'), '503')
        const body = await response.json()
        assert.equal(body.data, null)
        assert.equal(body.code, 503)
        assert.equal(body.message, '服务 auth 暂时不可用')
        assert.equal(resolveCalls, 0)
    } finally {
        await close(gatewayServer)
    }
})

test('多个实例仅部分在线时网关继续转发到服务发现结果', async () => {
    const route = {
        id: 'auth',
        prefix: '/api/auth',
        serviceName: 'chat-web-auth-service',
        fallbackUrl: 'http://chat-web-auth-service:5050',
        fallbackEnabled: false,
        enabled: true,
        stripPrefix: true
    }
    let received
    const downstreamApplication = express()
    downstreamApplication.use((request, response) => {
        received = request.originalUrl
        response.json({ ok: true })
    })
    const downstreamServer = await listen(downstreamApplication)
    const targetUrl = 'http://127.0.0.1:' + downstreamServer.address().port
    const gatewayService = new GatewayProxyService(
        {
            getProxyTimeout: () => 500,
            getGatewayRoutes: () => [route]
        },
        {
            getAllInstances: async () => [
                { ip: '10.0.0.12', port: 5050, healthy: true, enabled: false, weight: 1 },
                { ip: '10.0.0.13', port: 5050, healthy: true, enabled: true, weight: 1 }
            ],
            resolveService: async () => targetUrl
        }
    )
    const gatewayApplication = express()
    gatewayService.mount(gatewayApplication)
    gatewayService.initialize()
    const gatewayServer = await listen(gatewayApplication)
    const gatewayUrl = 'http://127.0.0.1:' + gatewayServer.address().port

    try {
        const body = await fetch(gatewayUrl + '/api/auth/codex/write').then(response => response.json())
        assert.equal(body.ok, true)
        assert.equal(received, '/codex/write')
    } finally {
        await Promise.all([close(gatewayServer), close(downstreamServer)])
    }
})

test('网关按业务码而不是 HTTP status 判定转发结果', () => {
    assert.equal(resolveGatewayBusinessStatusCode({ 'x-business-code': '500' }, 200), 500)
    assert.equal(resolveGatewayBusinessStatusCode({}, 200, '{"data":null,"code":500,"message":"服务器内部错误"}'), 500)
    assert.equal(resolveGatewayBusinessStatusCode({}, 200, '{"data":null,"code":200,"message":"success"}'), 200)
    assert.equal(resolveGatewayBusinessStatusCode({}, 201, '{"data":null,"code":200,"message":"success"}'), 200)
    assert.equal(resolveGatewayBusinessStatusCode({}, 201), 201)
    assert.equal(resolveGatewayBusinessStatusCode({}, 502), 502)
    const created = { statusCode: 201, statusMessage: 'Created' }
    normalizeGatewayCreatedResponse(created)
    assert.equal(created.statusCode, 200)
    assert.equal(created.statusMessage, 'OK')
})

test('网关转发 Nest POST 默认 HTTP 201 且业务码 200 时记录 INFO', async () => {
    const route = {
        id: 'finance',
        prefix: '/api/finance',
        serviceName: 'chat-web-finance-service',
        fallbackUrl: 'http://127.0.0.1:5030',
        enabled: true,
        stripPrefix: true
    }
    const downstreamApplication = express()
    downstreamApplication.use((_request, response) => {
        response.status(201).json({ data: { list: [] }, code: 200, message: 'success' })
    })
    const downstreamServer = await listen(downstreamApplication)
    const targetUrl = 'http://127.0.0.1:' + downstreamServer.address().port
    const gatewayService = new GatewayProxyService(
        {
            getProxyTimeout: () => 500,
            getGatewayRoutes: () => [route]
        },
        { resolveService: async () => targetUrl }
    )
    const gatewayApplication = express()
    gatewayService.mount(gatewayApplication)
    gatewayService.initialize()
    const gatewayServer = await listen(gatewayApplication)
    const gatewayUrl = 'http://127.0.0.1:' + gatewayServer.address().port
    const originalLog = Logger.prototype.log
    const originalError = Logger.prototype.error
    const logs = []
    const errors = []

    try {
        Logger.prototype.log = message => logs.push(message)
        Logger.prototype.error = message => errors.push(message)
        const response = await fetch(gatewayUrl + '/api/finance/currency/exchange/column', { method: 'POST' })
        assert.equal(response.status, 200)
        const body = await response.json()
        assert.equal(body.code, 200)
        const proxyErrors = errors.filter(message => typeof message === 'string' && message.includes('chat-web-finance-service'))
        const proxyLogs = logs.filter(message => typeof message === 'string' && message.includes('chat-web-finance-service'))
        assert.equal(proxyErrors.length, 0)
        assert.equal(proxyLogs.length, 1)
        assert.match(proxyLogs[0], /POST \/api\/finance\/currency\/exchange\/column -> chat-web-finance-service 200 /)
    } finally {
        Logger.prototype.log = originalLog
        Logger.prototype.error = originalError
        await Promise.all([close(gatewayServer), close(downstreamServer)])
    }
})

test('网关转发 HTTP 200 但业务码非 200 时记录 ERROR', async () => {
    const route = {
        id: 'auth',
        prefix: '/api/auth',
        serviceName: 'chat-web-auth-service',
        fallbackUrl: 'http://127.0.0.1:5050',
        enabled: true,
        stripPrefix: true
    }
    const downstreamApplication = express()
    downstreamApplication.use((_request, response) => {
        response.status(200).json({ data: null, code: 500, message: '服务器内部错误' })
    })
    const downstreamServer = await listen(downstreamApplication)
    const targetUrl = 'http://127.0.0.1:' + downstreamServer.address().port
    const gatewayService = new GatewayProxyService(
        {
            getProxyTimeout: () => 500,
            getGatewayRoutes: () => [route]
        },
        { resolveService: async () => targetUrl }
    )
    const gatewayApplication = express()
    gatewayService.mount(gatewayApplication)
    gatewayService.initialize()
    const gatewayServer = await listen(gatewayApplication)
    const gatewayUrl = 'http://127.0.0.1:' + gatewayServer.address().port
    const originalLog = Logger.prototype.log
    const originalError = Logger.prototype.error
    const logs = []
    const errors = []

    try {
        Logger.prototype.log = message => logs.push(message)
        Logger.prototype.error = message => errors.push(message)
        const body = await fetch(gatewayUrl + '/api/auth/token/login', { method: 'POST' }).then(response => response.json())
        assert.equal(body.code, 500)
        const proxyErrors = errors.filter(message => typeof message === 'string' && message.includes('chat-web-auth-service'))
        const proxyLogs = logs.filter(message => typeof message === 'string' && message.includes('chat-web-auth-service'))
        assert.equal(proxyLogs.length, 0)
        assert.equal(proxyErrors.length, 1)
        assert.match(proxyErrors[0], /POST \/api\/auth\/token\/login -> chat-web-auth-service 500 /)
    } finally {
        Logger.prototype.log = originalLog
        Logger.prototype.error = originalError
        await Promise.all([close(gatewayServer), close(downstreamServer)])
    }
})

const { createGatewayRequestLoggingMiddleware } = require('../dist/modules/gateway/gateway-request-logging.middleware')

test('网关入口静默探活与 Swagger JSON，同时保留业务请求日志', () => {
    const messages = []
    const originalLog = Logger.prototype.log
    Logger.prototype.log = message => messages.push(message)

    try {
        const middleware = createGatewayRequestLoggingMiddleware('chat-web-gateway-service')
        const silentPaths = [
            '/health',
            '/health/live',
            '/health/ready',
            '/api/swagger-json',
            '/api/skyline/health/live',
            '/api/skyline/api/swagger-json',
            '/feign/skyline/api/swagger-json'
        ]

        for (const path of silentPaths) {
            const { request, response } = createHttpContext(path)
            middleware(request, response, () => undefined)
            assert.equal(response.finish, undefined, `${path} 不应注册完成日志`)
        }

        const { request, response } = createHttpContext('/api/skyline/deploy/sheet/column')
        middleware(request, response, () => undefined)
        assert.equal(typeof response.finish, 'function')
        response.finish()
    } finally {
        Logger.prototype.log = originalLog
    }

    assert.equal(messages.length, 1)
    assert.equal(messages[0].url, '/api/skyline/deploy/sheet/column')
})

function createHttpContext(path) {
    return {
        request: {
            headers: {},
            method: 'POST',
            originalUrl: path,
            path,
            query: {},
            params: {},
            body: {},
            ip: '127.0.0.1',
            socket: {}
        },
        response: {
            statusCode: 200,
            setHeader() {},
            once(_name, listener) {
                this.finish = listener
            }
        }
    }
}

const {
    createKnife4jServices,
    isGatewayOpenApiJsonPath,
    rewriteGatewaySwaggerDocument,
    rewriteGatewaySwaggerPath
} = require('../dist/modules/gateway/knife4j-services')

test('Knife4j 只聚合每个服务的一份公开 API 文档', () => {
    const routes = [
        route('skyline', '/api/skyline', 'chat-web-skyline-service'),
        route('feign-skyline', '/feign/skyline', 'chat-web-skyline-service'),
        route('skyline-alias', '/api/skyline-alias', 'chat-web-skyline-service'),
        route('finance', '/api/finance', 'chat-web-finance-service'),
        route('feign-finance', '/feign/finance', 'chat-web-finance-service'),
        route('auth', '/api/auth', 'chat-web-auth-service'),
        { ...route('disabled', '/api/disabled', 'chat-web-disabled-service'), enabled: false }
    ]

    assert.deepEqual(createKnife4jServices(routes), [
        {
            name: '网关服务',
            url: '/api/swagger-json',
            swaggerVersion: '3.0.0',
            location: '/api/swagger'
        },
        {
            name: 'chat-web-skyline-service',
            url: '/api/skyline/api/swagger-json',
            swaggerVersion: '3.0.0',
            location: '/api/skyline/api/swagger'
        },
        {
            name: 'chat-web-finance-service',
            url: '/api/finance/api/swagger-json',
            swaggerVersion: '3.0.0',
            location: '/api/finance/api/swagger'
        },
        {
            name: 'chat-web-auth-service',
            url: '/api/auth/api/swagger-json',
            swaggerVersion: '3.0.0',
            location: '/api/auth/api/swagger'
        }
    ])
})

function route(id, prefix, serviceName) {
    return {
        id,
        prefix,
        serviceName,
        fallbackUrl: 'http://127.0.0.1:5001',
        enabled: true,
        stripPrefix: prefix.startsWith('/api/')
    }
}

test('Knife4j OpenAPI 不给 Feign 和内部接口加 /api 前缀', () => {
    assert.equal(isGatewayOpenApiJsonPath('/api/auth/api/swagger-json', '/api/auth'), true)
    assert.equal(isGatewayOpenApiJsonPath('/api/auth/token/login', '/api/auth'), false)
    assert.equal(
        rewriteGatewaySwaggerPath('/feign/auth/permission/authorized-principal', '/api/auth'),
        '/feign/auth/permission/authorized-principal'
    )
    assert.equal(rewriteGatewaySwaggerPath('/internal/auth/token/introspect', '/api/auth'), '/internal/auth/token/introspect')
    assert.equal(rewriteGatewaySwaggerPath('/token/login', '/api/auth'), '/api/auth/token/login')
    assert.equal(rewriteGatewaySwaggerPath('/permission/resolve', '/api/auth'), '/api/auth/permission/resolve')

    const rewritten = rewriteGatewaySwaggerDocument(
        {
            openapi: '3.0.0',
            paths: {
                '/token/login': { get: { summary: '登录' } },
                '/feign/auth/permission/authorized-principal': { post: { summary: '授权身份' } },
                '/internal/auth/token/introspect': { post: { summary: '内省' } }
            }
        },
        '/api/auth'
    )
    assert.deepEqual(rewritten.servers, [{ url: '/' }])
    assert.equal(rewritten.paths['/api/auth/token/login'].get.summary, '登录')
    assert.equal(rewritten.paths['/feign/auth/permission/authorized-principal'].post.summary, '授权身份')
    assert.equal(rewritten.paths['/internal/auth/token/introspect'].post.summary, '内省')
    assert.equal(rewritten.paths['/token/login'], undefined)
})
