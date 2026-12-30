import {useEffect, useEffectEvent, useRef} from 'react'
import {styled} from 'styled-components'
import type {ReactNode} from 'react'

import {ArrowLeftIcon} from '@sanity/icons/ArrowLeft'
import {ArrowRightIcon} from '@sanity/icons/ArrowRight'
import {Box, Button, Dialog, Flex, Text} from '@sanity/ui'

const PreviewBox = styled(Flex)`
  min-height: 240px;

  & > img {
    max-width: 100%;
    max-height: 70vh;
  }
  & > :not(img) {
    width: min(100%, 70vh);
  }
`

export function UndoToast({title, onUndo}: {title: string; onUndo: () => void}) {
  return (
    <Flex align='center' gap={3}>
      <Text size={1}>{title}</Text>
      <Button text='Undo' mode='ghost' fontSize={1} padding={2} onClick={onUndo} data-testid='finder-undo' />
    </Flex>
  )
}

export function PreviewDialog({
  id,
  name,
  index,
  count,
  onStep,
  onClose,
  children,
}: {
  id: string
  name: string
  index: number
  count: number
  onStep: (step: -1 | 1) => void
  onClose: () => void
  children: ReactNode
}) {
  const previous = useRef<HTMLButtonElement>(null)
  const next = useRef<HTMLButtonElement>(null)
  const step = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (event.key === 'ArrowLeft') onStep(-1)
    else if (event.key === 'ArrowRight') onStep(1)
  })
  useEffect(() => {
    window.addEventListener('keydown', step)
    return () => window.removeEventListener('keydown', step)
  }, [])
  // A focused button that turns disabled drops the focus to <body>, where the Dialog ignores Escape.
  useEffect(() => {
    const active = document.activeElement
    if (active === document.body || (active instanceof HTMLButtonElement && active.disabled))
      (index <= 0 ? next : previous).current?.focus()
  }, [index])
  return (
    <Dialog
      id={id}
      header={name}
      width={2}
      onClose={onClose}
      onClickOutside={onClose}
      data-testid='finder-preview'
      footer={
        <Flex align='center' justify='space-between' padding={2}>
          <Button
            mode='bleed'
            fontSize={1}
            padding={2}
            icon={ArrowLeftIcon}
            aria-label='Previous'
            ref={previous}
            disabled={index <= 0}
            onClick={() => onStep(-1)}
          />
          <Text size={1} muted>
            {index + 1} / {count}
          </Text>
          <Button
            mode='bleed'
            fontSize={1}
            padding={2}
            icon={ArrowRightIcon}
            aria-label='Next'
            ref={next}
            disabled={index >= count - 1}
            onClick={() => onStep(1)}
          />
        </Flex>
      }
    >
      <PreviewBox align='center' justify='center' padding={3}>
        {children}
      </PreviewBox>
    </Dialog>
  )
}

/** Asks before a delete that takes the content of a folder with it. */
export function DeleteDialog({
  id,
  title,
  onCancel,
  onDelete,
}: {
  id: string
  title: string
  onCancel: () => void
  onDelete: () => void
}) {
  // The Dialog focuses its close button in an effect of its own, which runs before this one.
  const confirm = useRef<HTMLButtonElement>(null)
  useEffect(() => confirm.current?.focus(), [])
  return (
    <Dialog
      id={id}
      header={title}
      width={1}
      onClose={onCancel}
      footer={
        <Flex gap={2} justify='flex-end' padding={3}>
          <Button mode='bleed' fontSize={1} text='Cancel' onClick={onCancel} />
          <Button
            tone='critical'
            fontSize={1}
            text='Delete'
            ref={confirm}
            data-testid='finder-confirm-delete'
            onClick={onDelete}
          />
        </Flex>
      }
    >
      <Box padding={4}>
        <Text size={1}>What is inside goes too. The files stay in the media library.</Text>
      </Box>
    </Dialog>
  )
}
