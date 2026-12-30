import {defineArrayMember, defineField, defineType} from 'sanity'
import {BlockContentIcon} from '@sanity/icons/BlockContent'
import {EnvelopeIcon} from '@sanity/icons/Envelope'
import {ImagesIcon} from '@sanity/icons/Images'
import {PlayIcon} from '@sanity/icons/Play'
import {RocketIcon} from '@sanity/icons/Rocket'

import {defineFinderField, finderListFields, finderListOrdering} from '../../src/index.tsx'

const image = (fields?: ReturnType<typeof defineField>[]) =>
  defineArrayMember({type: 'image', title: 'Image', ...(fields && {fields})})
/** A video as a plugin stores it: an object that points to the document of its asset. */
const video = () => defineArrayMember({type: 'video', title: 'Video'})

const hero = defineArrayMember({
  type: 'object',
  name: 'heroModule',
  title: 'Hero',
  icon: RocketIcon,
  fields: [
    defineField({name: 'heading', title: 'Heading', type: 'string', validation: (rule) => rule.required()}),
    defineField({name: 'image', title: 'Image', type: 'image'}),
  ],
  preview: {select: {title: 'heading'}, prepare: ({title}) => ({title, media: RocketIcon})},
})

const text = defineArrayMember({
  type: 'object',
  name: 'textModule',
  title: 'Text',
  icon: BlockContentIcon,
  fields: [
    defineField({name: 'title', title: 'Title', type: 'string'}),
    defineField({name: 'body', title: 'Body', type: 'text'}),
  ],
  preview: {select: {title: 'title', subtitle: 'body'}},
})

const carousel = defineArrayMember({
  type: 'object',
  name: 'carouselModule',
  title: 'Carousel',
  icon: ImagesIcon,
  fields: [
    defineField({name: 'title', title: 'Title', type: 'string'}),
    defineField({
      name: 'slides',
      title: 'Slides',
      type: 'array',
      of: [
        defineArrayMember({
          type: 'object',
          name: 'carouselSlide',
          title: 'Slide',
          fields: [defineField({name: 'caption', title: 'Caption', type: 'string'})],
          preview: {select: {title: 'caption'}},
        }),
      ],
    }),
  ],
  preview: {select: {title: 'title'}},
})

const testimonial = defineArrayMember({
  type: 'object',
  name: 'testimonialModule',
  title: 'Testimonial',
  fields: [
    defineField({name: 'quote', title: 'Quote', type: 'text'}),
    defineField({name: 'author', title: 'Author', type: 'string'}),
    defineField({name: 'role', title: 'Role', type: 'string'}),
  ],
  preview: {
    select: {author: 'author', role: 'role', quote: 'quote'},
    prepare: ({author, role, quote}) => ({
      title: [author, role].filter(Boolean).join(' / '),
      subtitle: quote,
      media: <span style={{fontSize: '1.5em'}}>💬</span>,
    }),
  },
})

const contact = defineArrayMember({
  type: 'object',
  name: 'contactModule',
  title: 'Contact',
  icon: EnvelopeIcon,
  fields: [
    defineField({name: 'title', title: 'Title', type: 'string'}),
    defineField({name: 'email', title: 'Email', type: 'string'}),
  ],
  preview: {select: {title: 'title', subtitle: 'email'}},
})

/** The lab: one field for each arrangement, one nested, one of images only, one of modules in sections, one of slides. */
const lab = defineType({
  name: 'finderLab',
  title: 'Finder lab',
  type: 'document',
  fields: [
    defineField({name: 'title', title: 'Title', type: 'string'}),
    defineFinderField({name: 'gallery', title: 'Gallery', of: [], media: [image(), video()], maxDepth: 3}),
    defineField({
      name: 'section',
      title: 'Section',
      type: 'object',
      fields: [
        defineFinderField({
          name: 'gallery',
          title: 'Section gallery',
          of: [], media: [image(), video()],
          maxDepth: 1,
          arrangement: 'mixed',
        }),
      ],
    }),
    defineFinderField({
      name: 'mediaFirstGallery',
      title: 'Media first gallery',
      of: [], media: [image(), video()],
      arrangement: 'mediaFirst',
    }),
    defineFinderField({
      name: 'imagesOnly',
      title: 'Images only',
      of: [image([defineField({name: 'caption', title: 'Caption', type: 'string'})])],
      maxDepth: 1,
    }),
    defineFinderField({
      name: 'modules',
      title: 'Modules',
      of: [hero, text, carousel, testimonial, contact],
      media: [image(), video()],
      folder: {name: 'section'},
      arrangement: 'mixed',
      maxDepth: 1,
      views: ['list', 'tiles'],
      rename: {
        testimonialModule: {
          read: ({author, role}) => [author, role].filter(Boolean).join(' / '),
          // A name typed without " / " keeps the stored role; one typed with nothing after it clears it.
          write: (name) => {
            const [author, role] = name.split('/').map((part) => part.trim())
            return role === undefined ? {author} : {author, role: role || undefined}
          },
        },
        contactModule: false,
      },
      options: {
        insertMenu: {
          filter: true,
          groups: [
            {name: 'intro', title: 'Intro', of: ['heroModule', 'textModule']},
            {name: 'media', title: 'Media', of: ['carouselModule']},
            {name: 'people', title: 'People', of: ['testimonialModule', 'contactModule']},
          ],
        },
      },
    }),
    defineFinderField({
      name: 'slides',
      title: 'Slides',
      of: [],
      media: [image(), video()],
      folder: {
        name: 'slide',
        validation: (rule) =>
          rule.custom(
            (slide) => ((slide?.items as unknown[] | undefined)?.length ?? 0) <= 2 || 'A slide holds at most 2 items',
          ),
      },
      arrangement: 'mixed',
      maxDepth: 1,
      views: ['tiles', 'list'],
    }),
    defineFinderField({name: 'filmstrip', title: 'Filmstrip', of: [image()], views: ['strip'], arrangement: 'mixed'}),
    defineFinderField({
      name: 'notes',
      title: 'Notes',
      of: [text, contact],
      media: [],
      rename: {textModule: 'body'},
    }),
    defineFinderField({name: 'films', title: 'Films', of: [{type: 'image'}, {type: 'praxi.video'}]}),
  ],
  preview: {select: {title: 'title'}},
})

const project = defineType({
  name: 'project',
  title: 'Project',
  type: 'document',
  orderings: [finderListOrdering],
  fields: [
    defineField({name: 'title', title: 'Title', type: 'string'}),
    defineField({name: 'client', title: 'Client', type: 'string', initialValue: 'New client'}),
    defineField({name: 'color', title: 'Color', type: 'string'}),
    ...finderListFields({type: 'project'}),
  ],
  preview: {select: {title: 'title', subtitle: 'client'}},
})

export const schemaTypes = [
  lab,
  project,
  defineType({
    name: 'video',
    title: 'Video',
    type: 'object',
    icon: PlayIcon,
    fields: [
      defineField({name: 'asset', title: 'Asset', type: 'reference', weak: true, to: [{type: 'videoAsset'}]}),
      defineField({name: 'caption', title: 'Caption', type: 'string'}),
    ],
    preview: {select: {title: 'caption'}, prepare: ({title}) => ({title, media: PlayIcon})},
  }),
  defineType({
    name: 'videoAsset',
    title: 'Video asset',
    type: 'document',
    fields: [defineField({name: 'originalFilename', title: 'File name', type: 'string'})],
  }),
]
