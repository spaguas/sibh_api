const Joi = require('joi');

const schema = Joi.object({
    id: Joi.string().hex().length(64).required(), //token da estação, comparado via sha256 com stations.token_identity
    data: Joi.date().iso().raw().required(), //date_hour, mantém a string original para não converter fuso
    chuva: Joi.number().min(0), //value, salvo no prefixo pluviométrico
    nivel: Joi.number(), //read_value, salvo no prefixo fluviométrico
    bateria: Joi.number() //battery_voltage
}).or('chuva', 'nivel')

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
