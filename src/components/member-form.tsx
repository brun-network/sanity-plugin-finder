import {ArrayOfObjectsItem, isArrayOfObjectsInputProps, isObjectInputProps, ObjectInput, pathToString} from 'sanity'
import type {
  ArrayOfObjectsInputProps,
  ArrayOfObjectsItemMember,
  ObjectInputProps,
  RenderArrayOfObjectsItemCallback,
  RenderInputCallback,
} from 'sanity'

/**
 * The form of one member of the field, `keys` being the folders on the way then the member. Sanity's own
 * item component carries the callbacks at each step, so a patch reaches the document at the right path.
 */
export function MemberForm({input, keys}: {input: ArrayOfObjectsInputProps; keys: string[]}) {
  const [key, ...rest] = keys
  const member = input.members.find(
    (other): other is ArrayOfObjectsItemMember => other.kind === 'item' && other.key === key,
  )
  if (!member) return null
  const at = pathToString(member.item.path)
  const renderItem: RenderArrayOfObjectsItemCallback = (item) =>
    pathToString(item.path) === at ? <>{item.children}</> : input.renderItem(item)
  const renderInput: RenderInputCallback = (props) =>
    rest.length && pathToString(props.path) === at && isObjectInputProps(props) ? (
      <FolderItems folder={props} renderInput={input.renderInput} keys={rest} />
    ) : (
      input.renderInput(props)
    )
  return (
    <ArrayOfObjectsItem
      member={member}
      renderAnnotation={input.renderAnnotation}
      renderBlock={input.renderBlock}
      renderInlineBlock={input.renderInlineBlock}
      renderField={input.renderField}
      renderInput={renderInput}
      renderItem={renderItem}
      renderPreview={input.renderPreview}
    />
  )
}

/** A folder drawn as its `items` field alone, itself drawn as the form of the next member on the way. */
function FolderItems({
  folder,
  renderInput,
  keys,
}: {
  folder: ObjectInputProps
  renderInput: ArrayOfObjectsInputProps['renderInput']
  keys: string[]
}) {
  const at = pathToString([...folder.path, 'items'])
  return (
    <ObjectInput
      {...folder}
      members={folder.members.filter((member) => member.kind === 'field' && member.name === 'items')}
      renderField={(field) =>
        pathToString(field.path) === at ? <>{field.children}</> : folder.renderField(field)
      }
      renderInput={(props) =>
        pathToString(props.path) === at && isArrayOfObjectsInputProps(props) ? (
          <MemberForm input={{...props, renderInput, renderField: folder.renderField}} keys={keys} />
        ) : (
          renderInput(props)
        )
      }
    />
  )
}
