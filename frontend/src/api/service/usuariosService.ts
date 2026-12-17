import { client } from '@/api/client'
import { usuarioSchema, usuariosSchema } from '@/types/api/schemas'

export interface UsuarioInput {
  nombre: string
  correo: string
  agencia_id: number | null
  marca_id: number | null
  es_superadmin: boolean
}


export interface UsuarioPatch {
  nombre?: string
  agencia_id?: number | null
  marca_id?: number | null
  activo?: boolean
  es_superadmin?: boolean
}


export const usuariosService = {
  async listar() {
    const { data } = await client.get('/usuarios')
    return usuariosSchema.parse(data)
  },
  async crear(input: UsuarioInput) {
    const { data } = await client.post('/usuarios', input)
    return usuarioSchema.parse(data)
  },
  async actualizar(id: number, patch: UsuarioPatch) {
    const { data } = await client.patch(`/usuarios/${id}`, patch)
    return usuarioSchema.parse(data)
  },
  async asignarRoles(id: number, roles: { rol_id: number; agencia_id: number | null }[]) {
    const { data } = await client.put(`/usuarios/${id}/roles`, { roles })
    return usuarioSchema.parse(data)
  },
}

