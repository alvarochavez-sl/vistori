import { notifications } from '@mantine/notifications'

import { apiError } from '@/api/client'

export const notifyOk = (message: string) => notifications.show({ message, color: 'dark', autoClose: 2600 })
export const notifyError = (error: unknown) =>
  notifications.show({ message: apiError(error), color: 'red', autoClose: 5000 })
