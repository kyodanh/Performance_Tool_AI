import { Flex, Select, Text } from '@radix-ui/themes'
import { useEffect, useState } from 'react'

import { PostmanEntry } from '@/handlers/postman/types'

interface PostmanPickerProps {
  /** The collection uid currently in the link field, if any. */
  value: string | null
  onPick: (uid: string) => void
}

/** Workspace → collection, listed with the saved API key. */
export function PostmanPicker({ value, onPick }: PostmanPickerProps) {
  const [workspaces, setWorkspaces] = useState<PostmanEntry[] | null>(null)
  const [workspaceId, setWorkspaceId] = useState<string | null>(null)
  const [collections, setCollections] = useState<PostmanEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  const handleError = (reason: unknown) =>
    setError(reason instanceof Error ? reason.message : String(reason))

  useEffect(() => {
    window.studio.postman
      .listWorkspaces()
      .then(setWorkspaces)
      .catch(handleError)
  }, [])

  useEffect(() => {
    if (workspaceId === null) {
      return
    }

    setCollections(null)
    window.studio.postman
      .listCollections(workspaceId)
      .then(setCollections)
      .catch(handleError)
  }, [workspaceId])

  return (
    <Flex direction="column" gap="1">
      <Text size="2" weight="medium">
        Pick from Postman
      </Text>
      <Flex gap="2">
        <Select.Root
          value={workspaceId ?? undefined}
          onValueChange={setWorkspaceId}
          disabled={workspaces === null}
        >
          <Select.Trigger
            css={{ flex: 1 }}
            placeholder={
              workspaces === null ? 'Loading workspaces…' : 'Workspace'
            }
          />
          <Select.Content position="popper">
            {workspaces?.map(({ id, name }) => (
              <Select.Item key={id} value={id}>
                {name}
              </Select.Item>
            ))}
          </Select.Content>
        </Select.Root>

        <Select.Root
          // Only shown as selected when it is in the list being shown.
          value={
            collections?.some(({ id }) => id === value)
              ? (value ?? undefined)
              : undefined
          }
          onValueChange={onPick}
          disabled={collections === null || collections.length === 0}
        >
          <Select.Trigger
            css={{ flex: 1 }}
            placeholder={
              workspaceId === null
                ? 'Collection'
                : collections === null
                  ? 'Loading collections…'
                  : collections.length === 0
                    ? 'No collections'
                    : 'Collection'
            }
          />
          <Select.Content position="popper">
            {collections?.map(({ id, name }) => (
              <Select.Item key={id} value={id}>
                {name}
              </Select.Item>
            ))}
          </Select.Content>
        </Select.Root>
      </Flex>
      {error && (
        <Text size="1" color="red">
          {error}
        </Text>
      )}
    </Flex>
  )
}
