import { Button } from '@radix-ui/themes'
import { RefreshCwIcon } from 'lucide-react'
import { ComponentProps, useState } from 'react'

import { PostmanSyncDialog } from './PostmanSyncDialog'

type PostmanSyncButtonProps = Pick<
  ComponentProps<typeof Button>,
  'variant' | 'size' | 'color'
>

/** For the empty list, where the toolbar holding the sync button is hidden. */
export function PostmanSyncButton(props: PostmanSyncButtonProps) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button {...props} onClick={() => setOpen(true)}>
        <RefreshCwIcon />
        Connect Postman
      </Button>
      {open && <PostmanSyncDialog open onOpenChange={setOpen} />}
    </>
  )
}
