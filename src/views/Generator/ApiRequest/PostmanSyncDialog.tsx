import { Badge, Button, Dialog, Flex, Text, TextField } from '@radix-ui/themes'
import { ChangeEvent, useEffect, useRef, useState } from 'react'

import { useGeneratorStore } from '@/store/generator'

import { parsePostmanEnvironment } from './parsePostman'
import { postmanCollectionUid } from './postmanLink'
import { PostmanPicker } from './PostmanPicker'
import { postmanLinkError, withoutSecrets } from './postmanSync'
import { usePostmanSync } from './usePostmanSync'

interface PostmanSyncDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Connects the generator to a Postman collection. Once connected, opening the
 * generator syncs it, so an API fixed in Postman shows up in the script.
 */
export function PostmanSyncDialog({
  open,
  onOpenChange,
}: PostmanSyncDialogProps) {
  const postman = useGeneratorStore((store) => store.postman)
  const setPostman = useGeneratorStore((store) => store.setPostman)
  const clearPostmanChanges = useGeneratorStore(
    (store) => store.clearPostmanChanges
  )
  const marked = useGeneratorStore(
    (store) =>
      store.manualRequests.filter((request) => request.postmanChange).length
  )
  const [url, setUrl] = useState(postman?.url ?? '')
  const [environment, setEnvironment] = useState(postman?.environment ?? {})
  const fileRef = useRef<HTMLInputElement>(null)
  const { sync, isSyncing } = usePostmanSync()
  const [hasKey, setHasKey] = useState(false)
  const [key, setKey] = useState('')
  const [keyError, setKeyError] = useState<string | null>(null)
  const [isSavingKey, setIsSavingKey] = useState(false)

  useEffect(() => {
    void window.studio.postman.hasKey().then(setHasKey)
  }, [])

  const error = url.trim() === '' ? null : postmanLinkError(url.trim())
  const variableCount = Object.keys(environment).length
  // A Via API link carries its own access key; a plain collection link needs ours.
  const needsKey =
    postmanCollectionUid(url) !== null && !url.includes('access_key=')

  async function handleSaveKey(value: string | null) {
    setIsSavingKey(true)
    setKeyError(null)

    try {
      await window.studio.postman.setKey(value)
      setHasKey(value !== null)
      setKey('')
    } catch (error) {
      setKeyError(error instanceof Error ? error.message : String(error))
    } finally {
      setIsSavingKey(false)
    }
  }

  async function handleEnvironment(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''

    if (file) {
      setEnvironment(
        withoutSecrets(parsePostmanEnvironment(await file.text()) ?? {})
      )
    }
  }

  async function handleSync() {
    await sync({ url: url.trim(), environment })
    onOpenChange(false)
  }

  function handleDisconnect() {
    setPostman(undefined)
    onOpenChange(false)
  }

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Content size="3" maxWidth="640px">
        <Dialog.Title>Postman sync</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="4">
          Link this script to a Postman collection. When an API is fixed in
          Postman, the script picks it up each time you open it and marks the
          requests that changed. Correlation rules and test data stay as they
          are.
        </Dialog.Description>

        <Flex direction="column" gap="3">
          <label>
            <Flex align="center" gap="2">
              <Text size="2" weight="medium">
                Postman API key
              </Text>
              {hasKey ? (
                <Badge color="green" size="1">
                  Saved on this computer
                </Badge>
              ) : (
                needsKey && (
                  <Badge color="amber" size="1">
                    Needed for this link
                  </Badge>
                )
              )}
            </Flex>
            <Flex gap="2" mt="1">
              <TextField.Root
                css={{ flex: 1 }}
                type="password"
                autoComplete="off"
                placeholder={
                  hasKey ? 'Paste a new key to replace it' : 'PMAK-…'
                }
                value={key}
                onChange={(event) => setKey(event.target.value)}
              />
              <Button
                variant="soft"
                disabled={key.trim() === ''}
                loading={isSavingKey}
                onClick={() => handleSaveKey(key)}
              >
                Save key
              </Button>
              {hasKey && (
                <Button
                  variant="soft"
                  color="red"
                  disabled={isSavingKey}
                  onClick={() => handleSaveKey(null)}
                >
                  Remove
                </Button>
              )}
            </Flex>
            <Text size="1" color={keyError ? 'red' : 'gray'}>
              {keyError ??
                'Postman → avatar → Settings → API keys. Works on the free plan. Stored encrypted on this computer, never in the .k6g file.'}
            </Text>
          </label>

          {hasKey && (
            <PostmanPicker value={postmanCollectionUid(url)} onPick={setUrl} />
          )}

          <label>
            <Text size="2" weight="medium">
              {hasKey ? 'Or paste a collection link' : 'Collection link'}
            </Text>
            <TextField.Root
              mt="1"
              placeholder="https://…postman.co/workspace/…/collection/9287079-…"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
            <Text size="1" color={error ? 'red' : 'gray'}>
              {error ??
                'In Postman, open the collection and copy the link from the address bar (or paste its id).'}
            </Text>
          </label>

          <Flex align="center" gap="2">
            <Button
              variant="soft"
              color="gray"
              size="1"
              onClick={() => fileRef.current?.click()}
            >
              Environment file…
            </Button>
            <Text size="1" color="gray">
              {variableCount > 0
                ? `${variableCount} variables kept (passwords, tokens and keys are left out)`
                : 'Optional: resolves variables like {{baseUrl}}'}
            </Text>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleEnvironment}
            />
          </Flex>

          {postman?.syncedAt && (
            <Text size="1" color="gray">
              Last synced {new Date(postman.syncedAt).toLocaleString()}
            </Text>
          )}
        </Flex>

        <Flex gap="3" mt="4" justify="end">
          {postman && (
            <Button
              variant="soft"
              color="red"
              mr="auto"
              onClick={handleDisconnect}
            >
              Disconnect
            </Button>
          )}
          {marked > 0 && (
            <Button variant="soft" color="gray" onClick={clearPostmanChanges}>
              Clear {marked} marks
            </Button>
          )}
          <Dialog.Close>
            <Button variant="soft" color="gray">
              Cancel
            </Button>
          </Dialog.Close>
          <Button
            disabled={
              url.trim() === '' || error !== null || (needsKey && !hasKey)
            }
            loading={isSyncing}
            onClick={handleSync}
          >
            {postman ? 'Sync now' : 'Connect and sync'}
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  )
}
