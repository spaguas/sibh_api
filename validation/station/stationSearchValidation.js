const Joi = require('joi');

const schema = Joi.object({
    q: Joi.string().trim().min(1).required(),
    limit: Joi.number().integer().positive().max(50).default(10),
    station_type_id: Joi.number().integer().positive(),
    with_data: Joi.boolean().default(true)
})

const handleValidation = async (params) =>{
    let validation = await validate(params)

    return validation
}

const validate = async params =>{
    return schema.validate(params, { abortEarly: false })
}

module.exports = {
    schema,
    handleValidation
}
