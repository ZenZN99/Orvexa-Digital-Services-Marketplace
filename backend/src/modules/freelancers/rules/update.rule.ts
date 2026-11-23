import { defineSchema, Validator } from 'lykosjs'
import { JobTitle } from '../schemas/enums/freelancers.enum'

export const UpdateFreelancerRule = defineSchema({
  jobTitle: Validator.enum(JobTitle).nullable(),
  about: Validator.string(3, 500).nullable(),
  skills: Validator.array(1, 10).nullable(),
  website: Validator.text().url().nullable(),
})
