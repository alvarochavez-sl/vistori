import { client } from '@/api/client'
import { authConfigSchema, sessionUserSchema } from '@/types/api/schemas'

export const authService = {
  async config() {
    const { data } = await client.get('/auth/config')
    return authConfigSchema.parse(data)
  },
  async me() {
    const { data } = await client.get('/auth/me')
    return sessionUserSchema.parse(data)
  },
  async devLogin(correo: string) {
    const { data } = await client.post('/auth/dev-login', { correo })
    return sessionUserSchema.parse(data)
  },
  async acceso(usuario: string, clave: string) {
    const { data } = await client.post('/auth/acceso', { usuario, clave })
    return sessionUserSchema.parse(data)
  },
  async logout() {
    await client.post('/auth/logout')
  },
  googleLoginUrl: '/api/auth/google/login',
}
